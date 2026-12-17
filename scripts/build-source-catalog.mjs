import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,lstatSync,realpathSync,existsSync,readdirSync,unlinkSync} from 'node:fs';
import {resolve,relative,dirname,basename} from 'node:path';
import {createHash} from 'node:crypto';
const root=realpathSync(process.cwd()),dir=resolve(root,'.source-context');mkdirSync(dir,{recursive:true});
if(process.argv.includes('--maps')){
 const maps={};for(const folder of ['dist/assets','dist','dist-api/apps/api','apps/frontend/public'])if(existsSync(folder))for(const name of readdirSync(folder)){if(!name.endsWith('.js.map'))continue;const path=resolve(folder,name),map=JSON.parse(readFileSync(path,'utf8'));map.sources=map.sources.map(source=>{const p=relative(root,resolve(dirname(path),source)).replaceAll('\\','/');return p;});map.sourcesContent=undefined;maps['/'+(folder==='dist/assets'?'assets/':folder==='dist'?'':folder==='apps/frontend/public'?'':folder+'/')+name.slice(0,-4)]=map;if(folder.startsWith('dist/')||folder==='dist')unlinkSync(path);}
 writeFileSync(resolve(dir,'maps.json'),JSON.stringify(maps));
}else{
 const ignoreHash=createHash('sha256').update(readFileSync('.gitignore')).digest('hex');
 let names=[],hasGit=false;
 try{names=execFileSync('git',['ls-files','--cached','--others','--exclude-standard','-z','--','apps','packages','api'],{stdio:['ignore','pipe','ignore']}).toString().split('\0').filter(Boolean);if(!names.length)throw new Error('No Git source inventory');hasGit=true;}catch{
  const manifest=JSON.parse(readFileSync('.source-manifest.json','utf8'));if(manifest.ignoreHash!==ignoreHash)throw new Error('Source manifest is stale: regenerate it with Git before deploying');names=manifest.files;
 }
 let ignored=[];if(hasGit)try{ignored=execFileSync('git',['check-ignore','--no-index','--stdin','-z'],{input:names.join('\0')+'\0',stdio:['pipe','pipe','ignore']}).toString().split('\0');}catch(e){ignored=e.stdout?.toString().split('\0')??[];}
 const blocked=new Set(ignored),files={};let bytes=0;for(const name of [...new Set(names)].sort()){
  if(blocked.has(name)||!/^((apps\/(api|frontend))|packages\/(recorder|protocol)|api)\/.+\.(tsx?|m?js)$/.test(name)||/(node_modules|dist|\.generated\.|supabase-ca|\.env|test-results|credentials|secrets)/i.test(name)||!existsSync(name)||lstatSync(name).isSymbolicLink())continue;
  const path=realpathSync(name);if(!path.startsWith(root+'/'))continue;const content=readFileSync(path,'utf8');if(Buffer.byteLength(content)>150000||bytes+Buffer.byteLength(content)>1500000)continue;files[name]={content,hash:createHash('sha256').update(content).digest('hex')};bytes+=Buffer.byteLength(content);
 }
 if(hasGit)writeFileSync('.source-manifest.json',JSON.stringify({ignoreHash,files:Object.keys(files)},null,2)+'\n');
 let revision=process.env.VERCEL_GIT_COMMIT_SHA??'';if(!revision)try{revision=execFileSync('git',['rev-parse','HEAD'],{stdio:['ignore','pipe','ignore']}).toString().trim();}catch{}
 const snapshot='sha256:'+createHash('sha256').update(JSON.stringify(Object.entries(files).map(([path,f])=>[path,f.hash]))).digest('hex').slice(0,20);writeFileSync(resolve(dir,'catalog.json'),JSON.stringify({revision:snapshot,commit:revision||null,files}));console.log('Private source catalog:',Object.keys(files).length,'files');
}
