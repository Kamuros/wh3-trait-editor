"""Build the small offline English/eligibility catalog from a pinned WH3 DB extract.
Usage: python tools/build-game-data.py --source-dir /path/to/9.0.6 --legacy-source-dir /path/to/9.0.5
Only names/labels and eligibility facts are emitted, never descriptions or assets.
"""
import argparse
import csv
import json
import pathlib
import re

SOURCE = 'ca81f8b34baa6d0ae277197497ec29162ac58b41'  # WH3-Dump: 9.0.6 hotfix
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--source-dir', type=pathlib.Path, required=True)
parser.add_argument('--legacy-source-dir', type=pathlib.Path, required=True, help='Pinned 9.0.5 extract for version-matched trait rules')
args = parser.parse_args()

def rows(name):
    with (args.source_dir / name).open(encoding='utf-8-sig', newline='') as stream:
        return [r for r in csv.DictReader(stream, delimiter='\t', quoting=csv.QUOTE_NONE) if not next(iter(r.values())).startswith('#')]

def db(name):
    return rows(f'db/{name}_tables/data__.tsv')

background_skills = {r['key'] for r in db('character_skills') if r['is_background_skill'] == 'true'}
with (args.legacy_source_dir / 'db/character_skills_tables/data__.tsv').open(encoding='utf-8-sig', newline='') as stream:
    background_skills.update(r['key'] for r in csv.DictReader(stream, delimiter='\t', quoting=csv.QUOTE_NONE) if r.get('is_background_skill') == 'true')
all_labels = {}
for name in ['names', 'character_skills', 'agent_subtypes', 'ancillaries']:
    all_labels.update({r['key']: r['text'] for r in rows(f'text/db/{name}__.loc.tsv') if r['text']})
labels = {k: v for k, v in all_labels.items() if k.startswith(('names_name_', 'agent_subtypes_onscreen_name_override_', 'ancillaries_onscreen_name_')) or (k.startswith('character_skills_localised_name_') and (k.removeprefix('character_skills_localised_name_') in background_skills or '_skill_innate_' in k))}
# Keep referenced label aliases, without copying unrelated prose or tables.
pending = list(labels.values())
while pending:
    for target in re.findall(r'\{\{tr:([^}]+)\}\}', pending.pop()):
        if target in all_labels and target not in labels:
            labels[target] = all_labels[target]
            pending.append(all_labels[target])

restricted = {r['ancillary'] for r in db('ancillary_ownership_content_pack_junctions')}
required_skills = {r['ancillary'] for r in db('ancillaries_required_skills')}
subtype_only = {r['ancillary'] for r in db('ancillaries_included_agent_subtypes')}
items = {}
for r in db('ancillaries'):
    standard = r['category'] in ['armour', 'weapon', 'talisman', 'enchanted_item', 'arcane_item'] or (r['category'] == 'general' and r['subcategory'] in ['follower', 'banner'])
    allowed = standard and r['randomly_dropped'] == 'true' and all(r[k] == 'false' for k in ['legendary_item', 'unique_to_world', 'unique_to_faction', 'mp_exclusive']) and r['key'] not in restricted | subtype_only | required_skills and bool(r['faction_set'])
    items[r['key']] = {'category': r['subcategory'] or r['category'], 'pool': r['faction_set'] if allowed else ''}
sets = {}
for r in db('faction_set_items'):
    if r['set'] not in {v['pool'] for v in items.values() if v['pool']}:
        continue
    sets.setdefault(r['set'], []).append([r['culture'], r['subculture'], r['faction'], r['remove'] == 'true'])
def trait_rules_for(source):
    def source_db(name):
        with (source / f"db/{name}_tables/data__.tsv").open(encoding="utf-8-sig", newline="") as stream:
            return [r for r in csv.DictReader(stream, delimiter="\t", quoting=csv.QUOTE_NONE) if not next(iter(r.values())).startswith("#")]
    skills = {r['key']: r for r in source_db('character_skills')}
    nodes = {r['key']: r for r in source_db('character_skill_nodes')}
    node_sets = {r['key']: r for r in source_db('character_skill_node_sets')}
    trait_rules = {}
    for member in source_db('character_skill_node_set_items'):
        if member['mod_disabled'] == 'true':
            continue
        node, group = nodes.get(member['item']), node_sets.get(member['set'])
        if not node or not group or not group['agent_subtype_key']:
            continue
        skill = skills.get(node['character_skill_key'])
        if not skill or skill['is_background_skill'] != 'true' or node['points_on_creation'] != '0':
            continue
        # Campaign/sex are not yet decoded by the editor: omit restricted choices.
        if group['campaign_key'] or node['campaign_key'] or skill['is_female_only_background_skill'] == 'true' or skill['is_male_only_background_skill'] == 'true':
            continue
        if float(skill['background_weighting']) <= 0:
            continue
        rule = [node['character_skill_key'], group['agent_key'], group['faction_key'], group['subculture'], node['faction_key'], node['subculture']]
        rules = trait_rules.setdefault(group['agent_subtype_key'], [])
        if rule not in rules:
            rules.append(rule)
    return trait_rules

data = {
    'version': '9.0.6', 'source': f'https://github.com/Shazbot/WH3-Dump/tree/{SOURCE}',
    'labels': labels, 'backgroundSkills': sorted(background_skills),
    # Non-generated character types include legendary and other unique/scripted characters.
    'protectedSubtypes': [r['key'] for r in db('agent_subtypes') if r['auto_generate'] == 'false' or r['recruitment_category'] == 'legendary_lords'],
    'regularSubtypes': [r['key'] for r in db('agent_subtypes') if r['auto_generate'] == 'true' and r['recruitment_category'] != 'legendary_lords'],
    'items': items, 'sets': sets, 'traitRules': trait_rules_for(args.source_dir), 'traitRules905': trait_rules_for(args.legacy_source_dir),
    'factions': {r['key']: r['subculture'] for r in db('factions')},
    'cultures': {r['subculture']: r['culture'] for r in db('cultures_subcultures')},
}
output = pathlib.Path(__file__).resolve().parents[1] / 'js/game-data.js'
output.write_text('// Generated by tools/build-game-data.py; source and scope: docs/game-data.md.\nwindow.TwGameData = ' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n', encoding='utf-8')
print(f'{len(labels)} labels, {len(items)} item definitions, {len(data["protectedSubtypes"])} protected subtypes; {output.stat().st_size:,} bytes')
