import { S3Client,PutObjectCommand,GetObjectCommand,HeadObjectCommand,HeadBucketCommand,CreateMultipartUploadCommand,UploadPartCommand,ListPartsCommand,CompleteMultipartUploadCommand,AbortMultipartUploadCommand,ListObjectsV2Command,DeleteObjectsCommand,PutBucketCorsCommand,PutBucketLifecycleConfigurationCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
export const CHUNK=8*1024*1024;
export class ObjectStore {
 constructor(env){
  const options={region:env.S3_REGION??"garage",forcePathStyle:true,credentials:{accessKeyId:env.S3_ACCESS_KEY,secretAccessKey:env.S3_SECRET_KEY},requestChecksumCalculation:"WHEN_REQUIRED",responseChecksumValidation:"WHEN_REQUIRED"};
  this.local=new S3Client({...options,endpoint:env.S3_INTERNAL_ENDPOINT});
  this.browser=new S3Client({...options,endpoint:env.S3_PUBLIC_ENDPOINT});
  this.bucket=env.S3_BUCKET??"epocar-shooting";
 }
 send(command){return this.local.send(command,{abortSignal:AbortSignal.timeout(30000)});}
 command(Type,data={}){return new Type({Bucket:this.bucket,...data});}
 async headBucket(){await this.send(this.command(HeadBucketCommand));}
 async configure(origin){
  await this.send(this.command(PutBucketCorsCommand,{CORSConfiguration:{CORSRules:[{AllowedOrigins:[origin],AllowedMethods:["PUT","GET","HEAD"],AllowedHeaders:["content-type","content-length"],ExposeHeaders:["ETag"],MaxAgeSeconds:300}]}}));
  await this.send(this.command(PutBucketLifecycleConfigurationCommand,{LifecycleConfiguration:{Rules:[{ID:"incomplete-uploads",Status:"Enabled",Filter:{Prefix:"incoming/"},AbortIncompleteMultipartUpload:{DaysAfterInitiation:1}}]}}));
 }
 async begin(id,mime){return (await this.send(this.command(CreateMultipartUploadCommand,{Key:"incoming/"+id,ContentType:mime}))).UploadId;}
 async abort(id,uploadId){if(uploadId)await this.send(this.command(AbortMultipartUploadCommand,{Key:"incoming/"+id,UploadId:uploadId})).catch(e=>{if(e.name!=="NoSuchUpload")throw e;});}
 async parts(id,uploadId){
  const parts=[];let marker;
  do {const page=await this.send(this.command(ListPartsCommand,{Key:"incoming/"+id,UploadId:uploadId,PartNumberMarker:marker}));parts.push(...(page.Parts??[]));marker=page.IsTruncated?page.NextPartNumberMarker:undefined;}while(marker);
  return parts;
 }
 async signUpload(id,bytes,mime,uploadId,part) {
  const command=uploadId?this.command(UploadPartCommand,{Key:"incoming/"+id,UploadId:uploadId,PartNumber:part,ContentLength:Math.min(CHUNK,bytes-(part-1)*CHUNK)}):
   this.command(PutObjectCommand,{Key:"incoming/"+id,ContentType:mime,ContentLength:bytes});
  return getSignedUrl(this.browser,command,{expiresIn:900,signableHeaders:new Set(["content-length","content-type"])});
 }
 async complete(id,uploadId,parts){await this.send(this.command(CompleteMultipartUploadCommand,{Key:"incoming/"+id,UploadId:uploadId,MultipartUpload:{Parts:parts.map(p=>({PartNumber:p.PartNumber,ETag:p.ETag}))}}));}
 async head(key){return this.send(this.command(HeadObjectCommand,{Key:key}));}
 async read(key,maxBytes){
  const result=await this.send(this.command(GetObjectCommand,{Key:key}));
  if(result.ContentLength>maxBytes){result.Body.destroy();throw new Error("file_too_large");}
  const chunks=[];let bytes=0;
  for await(const part of result.Body){bytes+=part.length;if(bytes>maxBytes){result.Body.destroy();throw new Error("file_too_large");}chunks.push(part);}
  return Buffer.concat(chunks);
 }
 async put(key,body,type){await this.send(this.command(PutObjectCommand,{Key:key,Body:body,ContentType:type,CacheControl:"private, no-store"}));}
 async signRead(key,seconds,download){return getSignedUrl(this.browser,this.command(GetObjectCommand,{Key:key,ResponseCacheControl:"private, no-store",...(download?{ResponseContentDisposition:'attachment; filename="epocar-'+download+'.jpg"'}:{})}),{expiresIn:seconds});}
 async stream(key){return this.send(this.command(GetObjectCommand,{Key:key}));}
 async removePrefix(prefix){
  let marker;
  do{const page=await this.send(this.command(ListObjectsV2Command,{Prefix:prefix,ContinuationToken:marker}));
   if(page.Contents?.length){const deleted=await this.send(this.command(DeleteObjectsCommand,{Delete:{Objects:page.Contents.map(o=>({Key:o.Key}))}}));if(deleted.Errors?.length)throw new Error("delete_failed");}
   marker=page.IsTruncated?page.NextContinuationToken:undefined;
  }while(marker);
 }
}
