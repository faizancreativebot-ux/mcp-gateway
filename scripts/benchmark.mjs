import { performance } from "node:perf_hooks";
import { compilePolicy,decide } from "../dist/src/policy.js";
const policy=await compilePolicy({version:1,principals:{benchmark:{tools:{read:{effect:"allow",arguments:{type:"object",properties:{path:{type:"string"}},required:["path"],additionalProperties:false}}}}}});
const N=20000,samples=[];
for(let i=0;i<1000;i++)await decide(policy,"benchmark","read",{path:"/synthetic"});
const start=performance.now();
for(let i=0;i<N;i++){const t=performance.now();await decide(policy,"benchmark","read",{path:"/synthetic"});samples.push(performance.now()-t)}
const elapsed=performance.now()-start;samples.sort((a,b)=>a-b);
console.log(JSON.stringify({scope:"policy engine only; no HTTP, network, journal, approvals or upstream",node:process.version,platform:process.platform,iterations:N,elapsedMs:elapsed,decisionsPerSecond:N*1000/elapsed,p50Ms:samples[Math.floor(N*.5)],p95Ms:samples[Math.floor(N*.95)]}));
