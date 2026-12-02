import { statfs } from "node:fs/promises";
import { freemem,totalmem } from "node:os";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
export async function preflight(env=process.env,reservedBytes=0) {
 const disk=await statfs(env.MEDIA_DATA_DIR??"/storage");
 const diskFree=Number(disk.bavail)*Number(disk.bsize);
 let memoryLimit=totalmem(),memoryUsed=0;
 try{const value=Number((await readFile("/sys/fs/cgroup/memory.max","utf8")).trim());if(Number.isFinite(value)&&value>0)memoryLimit=Math.min(memoryLimit,value);}catch{/* non-container host */}
 try{memoryUsed=Number((await readFile("/sys/fs/cgroup/memory.current","utf8")).trim())||0;}catch{/* non-container host */}
 const quota=Number(env.MEDIA_QUOTA_BYTES??0),minFree=Number(env.MEDIA_MIN_FREE_BYTES??2*1024**3);
 const validDate=value=>!!value&&Number.isFinite(Date.parse(value))&&Date.parse(value)<=Date.now();
 const capacityVerified=validDate(env.MEDIA_CAPACITY_VERIFIED_AT),backupVerified=validDate(env.MEDIA_BACKUP_VERIFIED_AT);
 const enabled=env.MEDIA_UPLOADS_ENABLED==="true"&&capacityVerified&&backupVerified&&quota>0&&Math.max(0,quota-reservedBytes)<=diskFree-minFree&&memoryLimit>=512*1024**2;
 return {enabled,disk_free_bytes:diskFree,quota_bytes:quota,memory_limit_bytes:memoryLimit,memory_available_bytes:Math.max(0,Math.min(freemem(),memoryLimit-memoryUsed)),
  capacity_verified:capacityVerified,backup_verified:backupVerified,traffic_verified:capacityVerified,min_free_bytes:minFree};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await preflight(),null,2));}catch{console.error("Preflight non disponibile");process.exitCode=1;}
}
