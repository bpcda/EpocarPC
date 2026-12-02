import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { prepareImage,privateJpeg } from "../images.mjs";
const hash=buffer=>createHash("sha256").update(buffer).digest("hex");
test("full JPEG retains exact pixels and full resolution while removing descriptive metadata",async()=>{
 const original=await sharp({create:{width:3200,height:2100,channels:3,background:"#ba1212"}}).jpeg({progressive:true}).withExif({IFD0:{Artist:"PRIVATE PERSON"},IFD3:{GPSLatitude:"1/1 2/1 3/1",GPSLatitudeRef:"N"}}).toBuffer();
 const result=await prepareImage(original,{sha256:hash(original),mime:"image/jpeg"});
 assert.equal(result.width,3200);assert.equal(result.height,2100);
 assert.equal((await sharp(result.thumb).metadata()).width,600);
 assert.equal((await sharp(result.preview).metadata()).width,1600);
 assert.equal((await sharp(result.full).metadata()).exif,undefined);
 assert.ok(!result.full.includes(Buffer.from("PRIVATE PERSON")));
 assert.deepEqual(await sharp(result.full).raw().toBuffer(),await sharp(original).raw().toBuffer());
});
test("orientation is retained without preserving original EXIF",async()=>{
 const original=await sharp({create:{width:40,height:20,channels:3,background:"blue"}}).jpeg().withMetadata({orientation:6}).withExif({IFD0:{Artist:"PRIVATE PERSON"}}).toBuffer();
 const result=privateJpeg(original,6),metadata=await sharp(result).metadata();
 assert.equal(metadata.orientation,6);assert.ok(!result.includes(Buffer.from("PRIVATE PERSON")));
 const rotated=await sharp(result).rotate().toBuffer();
 assert.equal((await sharp(rotated).metadata()).width,20);
});
test("rejects mismatched hashes, false MIME, corrupt bytes and excessive dimensions",async()=>{
 const image=await sharp({create:{width:100,height:100,channels:3,background:"red"}}).png().toBuffer();
 await assert.rejects(prepareImage(image,{sha256:"0".repeat(64),mime:"image/png"}));
 await assert.rejects(prepareImage(image,{sha256:hash(image),mime:"image/jpeg"}));
 await assert.rejects(prepareImage(image,{sha256:hash(image),mime:"image/png",maxPixels:100}));
 assert.throws(()=>privateJpeg(Buffer.from([255,216,255,225,0,20])));
});
test("PNG remains full resolution and becomes a metadata-free downloadable JPEG",async()=>{
 const png=await sharp({create:{width:100,height:60,channels:4,background:{r:255,g:0,b:0,alpha:0.5}}}).png().toBuffer();
 const result=await prepareImage(png,{sha256:hash(png),mime:"image/png"});
 const meta=await sharp(result.full).metadata();assert.equal(meta.format,"jpeg");assert.equal(meta.width,100);assert.equal(meta.height,60);
});
