#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { issueToken } from "./identity.js";
async function main(){
  const [path,principal,audience]=process.argv.slice(2);
  if(!path||!principal||!audience)throw new Error("Usage: node dist/src/token-cli.js private.pem PRINCIPAL AUDIENCE");
  process.stdout.write(issueToken(await readFile(path,"utf8"),principal,audience)+"\n");
}
main().catch(()=>{process.stderr.write("Token issuance failed. Check key and arguments.\n");process.exitCode=1});
