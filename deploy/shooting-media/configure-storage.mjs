import { ObjectStore } from "./storage.mjs";
try{
 const store=new ObjectStore(process.env);
 await store.headBucket();
 await store.configure(process.env.SITE_ORIGIN??"https://epocarpc.com");
 console.log("CORS e pulizia dei multipart configurati nel bucket fotografico EPOCAR.");
}catch{console.error("Configurazione archivio non riuscita.");process.exitCode=1;}
