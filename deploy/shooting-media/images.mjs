import sharp from "sharp";
import { createHash } from "node:crypto";
sharp.cache({memory:32,files:0,items:10});
sharp.concurrency(1);

// Keep JPEG coefficients and colour profiles, replace all descriptive metadata with orientation only.
export function privateJpeg(input,orientation=1) {
 if(input[0]!==255||input[1]!==216) throw new Error("invalid_jpeg");
 const parts=[input.subarray(0,2)];
 if(orientation>1&&orientation<=8) {
  const exif=Buffer.from("ffe1002245786966000049492a0008000000010012010300010000000100000000000000","hex");
  exif.writeUInt16LE(orientation,28);parts.push(exif);
 }
 let pos=2;
 while(pos<input.length) {
  if(input[pos]!==255)throw new Error("invalid_jpeg");
  const start=pos;while(input[pos]===255)pos++;
  const marker=input[pos++];
  if(marker===0xd9){parts.push(input.subarray(start,pos));return Buffer.concat(parts);}
  if(marker===0||marker===0xd8||marker===undefined)throw new Error("invalid_jpeg");
  if(marker>=0xd0&&marker<=0xd7){parts.push(input.subarray(start,pos));continue;}
  if(pos+2>input.length)throw new Error("invalid_jpeg");
  const length=input.readUInt16BE(pos),end=pos+length;
  if(length<2||end>input.length)throw new Error("invalid_jpeg");
  const metadata=(marker>=0xe0&&marker<=0xef)||marker===0xfe;
  const keep=marker===0xe0||marker===0xee||(marker===0xe2&&input.subarray(pos+2,pos+14).toString("ascii")==="ICC_PROFILE\0");
  if(!metadata||keep)parts.push(input.subarray(start,end));
  pos=end;
  if(marker===0xda) {
   const scan=pos;
   while(pos<input.length) {
    if(input[pos]!==255){pos++;continue;}
    let next=pos+1;while(input[next]===255)next++;
    if(input[next]===0||(input[next]>=0xd0&&input[next]<=0xd7)){pos=next+1;continue;}
    break;
   }
   parts.push(input.subarray(scan,pos));
  }
 }
 throw new Error("invalid_jpeg");
}
export async function prepareImage(input,{sha256,mime,maxPixels=40_000_000}) {
 if(createHash("sha256").update(input).digest("hex")!==sha256)throw new Error("hash_mismatch");
 const opts={limitInputPixels:maxPixels,failOn:"warning",sequentialRead:true};
 const meta=await sharp(input,opts).timeout({seconds:120}).metadata();
 if(!["jpeg","png","webp"].includes(meta.format)||mime!==({jpeg:"image/jpeg",png:"image/png",webp:"image/webp"})[meta.format]
  ||(meta.pages??1)!==1||!meta.width||!meta.height||meta.width*meta.height>maxPixels)throw new Error("invalid_image");
 // Fully decode even JPEGs whose private download is not recompressed.
 await sharp(input,opts).timeout({seconds:120}).resize(1,1).raw().toBuffer();
 const full=meta.format==="jpeg"?privateJpeg(input,meta.orientation):await sharp(input,opts).timeout({seconds:120}).rotate().flatten({background:"#fff"}).jpeg({quality:95,chromaSubsampling:"4:4:4"}).toBuffer();
 const preview=await sharp(input,opts).timeout({seconds:120}).rotate().resize(1600,1600,{fit:"inside",withoutEnlargement:true}).webp({quality:82}).toBuffer();
 const thumb=await sharp(input,opts).timeout({seconds:120}).rotate().resize(600,600,{fit:"inside",withoutEnlargement:true}).webp({quality:76}).toBuffer();
 return {full,preview,thumb,width:meta.width,height:meta.height};
}
export async function publicImage(full,maxPixels=40_000_000) {
 return sharp(full,{limitInputPixels:maxPixels,failOn:"warning"}).timeout({seconds:120}).rotate().resize(2400,2400,{fit:"inside",withoutEnlargement:true}).jpeg({quality:88}).toBuffer();
}
