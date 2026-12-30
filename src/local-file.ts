import { closeSync, openSync, unlinkSync, writeFileSync, fsyncSync, renameSync } from "node:fs";
import { randomUUID } from "node:crypto";
export function exclusive(path:string):()=>void {
  const lock=path+".lock",fd=openSync(lock,"wx",0o600);
  try{writeFileSync(fd,String(process.pid)+"\n");closeSync(fd)}catch(e){try{closeSync(fd)}catch{};try{unlinkSync(lock)}catch{};throw e}
  let released=false;
  return ()=>{if(!released){released=true;unlinkSync(lock)}};
}
export function atomicJson(path:string,value:unknown){
  const temp=path+"."+randomUUID()+".tmp";
  let fd:number|undefined;
  try{fd=openSync(temp,"wx",0o600);writeFileSync(fd,JSON.stringify(value,null,2)+"\n","utf8");fsyncSync(fd);closeSync(fd);fd=undefined;renameSync(temp,path)}
  finally{if(fd!==undefined)closeSync(fd);try{unlinkSync(temp)}catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e}}
}
