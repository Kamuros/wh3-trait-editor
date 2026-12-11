const {spawnSync}=require('node:child_process');
for(const name of ['esf-format','player-faction','localisation','roundtrip','compressed-roundtrip','large-campaign','inventory','name-status','eligibility-security','full-pools','fuzz','browser-names','editor-recovery']){
 const r=spawnSync(process.execPath,[require('node:path').join(__dirname,name+'.cjs')],{stdio:'inherit',timeout:120000});if(r.status!==0)process.exit(r.status||1);
}
