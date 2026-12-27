import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const expected=JSON.parse(fs.readFileSync('expected-dist.json','utf8')).files;
const root='dist';
function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{
 const p=path.join(dir,e.name);return e.isDirectory()?walk(p):[path.relative(root,p).replaceAll(path.sep,'/')];
});}
const actual=walk(root).sort(),wanted=expected.map(x=>x.path).sort();
if(JSON.stringify(actual)!==JSON.stringify(wanted))throw Error('Different static file list: '+JSON.stringify({actual,wanted}));
for(const r of expected){const b=fs.readFileSync(path.join(root,r.path)),digest=crypto.createHash('sha256').update(b).digest('hex');
 if(b.length!==r.size||digest!==r.sha256)throw Error('Different file: '+r.path+' '+digest);
}
console.log('Exact tested static distribution:',expected.length,'files with verified size/SHA256');
