import { jsPDF } from "jspdf";
import qrcode from "qrcode-generator";
import DOMPurify from "dompurify";
import regular from "@/assets/pdf/Inter-Regular.ttf?url";
import semibold from "@/assets/pdf/Inter-Semibold.ttf?url";
import headline from "@/assets/pdf/BebasNeue-Regular.ttf?url";
import logo from "@/assets/logo-epocar.png";
import { supabase } from "@/integrations/supabase/client";
import { formatItineraryDuration, itineraryRecommendationCategories, itineraryVehicles, type Itinerary } from "./itineraries";

const burgundy: [number, number, number] = [77, 29, 27];
const base64 = (bytes: Uint8Array) => { let out = ""; for (let i=0;i<bytes.length;i+=8192) out += String.fromCharCode(...bytes.subarray(i,i+8192)); return btoa(out); };
let fonts: Promise<string[]> | undefined;
async function timedFetch(url: string, milliseconds: number) {
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),milliseconds);
 try {return await fetch(url,{signal:controller.signal});} finally {clearTimeout(timer);}
}
async function asset(url: string) { const result=await timedFetch(url,12000); if(!result.ok) throw new Error("Risorsa PDF non disponibile."); return base64(new Uint8Array(await result.arrayBuffer())); }
export function itineraryText(content: string): string[] {
 const clean=DOMPurify.sanitize(content,{ALLOWED_TAGS:["p","br","ul","ol","li","h1","h2","h3","blockquote","strong","em"],ALLOWED_ATTR:[]});
 const root=new DOMParser().parseFromString(clean,"text/html").body;
 root.querySelectorAll("br").forEach(el=>el.replaceWith("\n"));
 root.querySelectorAll("li").forEach(el=>{const prefix=el.parentElement?.tagName==="OL" ? String(Array.from(el.parentElement.children).indexOf(el)+1)+". " : "• ";el.prepend(prefix);el.append("\n");});
 root.querySelectorAll("p,h1,h2,h3,blockquote,ul,ol").forEach(el=>el.append("\n"));
 return (root.textContent ?? "").split(/\n+/).map(s=>s.trim()).filter(Boolean);
}
async function coverImage(row: Itinerary): Promise<string | null> {
 try {
  let url=row.image_url;
  if(row.cover_path) { const result=await supabase.storage.from("itinerary-community-images").createSignedUrl(row.cover_path,60); url=result.data?.signedUrl ?? ""; }
  if(!url) return null;
  const response=await timedFetch(url,8000); if(!response.ok) return null;
  const blob=await response.blob(); if(blob.size>5*1024*1024 || !/^image\/(jpeg|png|webp)$/.test(blob.type)) return null;
  const bitmap=await createImageBitmap(blob);
  try {
   const canvas=document.createElement("canvas"); const ratio=Math.min(1,1400/Math.max(bitmap.width,bitmap.height));
   canvas.width=Math.max(1,Math.round(bitmap.width*ratio));canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
   const ctx=canvas.getContext("2d");if(!ctx)return null;ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
   return canvas.toDataURL("image/jpeg",0.85);
  } finally { bitmap.close(); }
 } catch { return null; }
}
export async function buildItineraryPdf(row: Itinerary, options: { cover?: string | null; now?: Date } = {}) {
 if(!row.published) throw new Error("Il PDF è disponibile per gli itinerari pubblicati.");
 if(!fonts) fonts=Promise.all([regular,semibold,headline].map(asset)).catch(e=>{fonts=undefined;throw e;});
 const [fontData,logoData,cover]=await Promise.all([fonts,asset(logo),options.cover!==undefined ? Promise.resolve(options.cover) : coverImage(row)]);
 const doc=new jsPDF({unit:"mm",format:"a4",putOnlyUsedFonts:true});
 for(const [index,name,style] of [[0,"Inter","normal"],[1,"Inter","bold"],[2,"Bebas","normal"]] as const){
  const filename=`epocar-${index}.ttf`;doc.addFileToVFS(filename,fontData[index]);doc.addFont(filename,name,style);
 }
 doc.setProperties({title:row.title,author:"Associazione EPOCAR",subject:"Itinerario Epocar",creator:"Epocar"});
 const left=18,width=174,bottom=275;let y=40;
 function header() {
  doc.setFillColor(...burgundy);doc.rect(0,0,210,29,"F");
  doc.setFillColor(255,255,255);doc.circle(left+9.5,14.5,10.5,"F");
  doc.addImage("data:image/png;base64,"+logoData,"PNG",left,5,19,19);
  doc.setFont("Bebas","normal");doc.setFontSize(19);doc.setTextColor(255);doc.text("EPOCAR",43,13);
  doc.setFont("Inter","normal");doc.setFontSize(8);doc.text("ITINERARI · PASSIONE PER I MOTORI STORICI",43,20);
  doc.setTextColor(35);
 }
 header();
 function page(){doc.addPage();header();y=40;}
 function room(height:number){if(y+height>bottom)page();}
 function text(value:string,size=10,bold=false,indent=0) {
  doc.setFont("Inter",bold?"bold":"normal");doc.setFontSize(size);doc.setTextColor(35);
  const lines=doc.splitTextToSize(value,width-indent) as string[];
  const lineHeight=size*0.49;
  for(const line of lines){room(lineHeight);doc.text(line,left+indent,y);y+=lineHeight;}
  y+=2.5;
 }
 function title(value:string){
  room(22);doc.setDrawColor(210,201,195);doc.line(left,y-2,192,y-2);y+=7;
  doc.setFont("Bebas","normal");doc.setFontSize(19);doc.setTextColor(...burgundy);
  for(const line of doc.splitTextToSize(value,width) as string[]){room(9);doc.text(line,left,y);y+=8;}y+=4;
 }
 doc.setFont("Bebas","normal");doc.setFontSize(30);doc.setTextColor(...burgundy);
 for(const line of doc.splitTextToSize(row.title,width) as string[]){room(13);doc.text(line,left,y);y+=12;}
 y+=3;
 text(`${row.source==="community"?"Community":"Redazione Epocar"} · ${row.author_name ?? "Redazione Epocar"}`,9);
 if(row.area)text(row.area,9);
 text(row.summary,11);
 if(cover){
  try{const properties=doc.getImageProperties(cover);const h=Math.min(65,width*properties.height/properties.width);const w=h*properties.width/properties.height;room(h+8);doc.addImage(cover,"JPEG",left+(width-w)/2,y,w,h);y+=h+8;}catch{/* A missing or unreadable cover never blocks the itinerary. */}
 }
 title("Il percorso");
 text("Partenza: "+row.start,10,true);text("Arrivo: "+row.finish,10,true);
 const info=[row.vehicles.map(v=>itineraryVehicles[v]).join(", "),row.distance_km!=null ? row.distance_km.toLocaleString("it-IT")+" km indicativi" : "",row.duration_minutes!=null ? formatItineraryDuration(row.duration_minutes)+" indicativi" : ""].filter(Boolean).join(" · ");
 if(info)text(info,9);
 if(row.map_url){
  title("Apri la mappa");
  let qr=qrcode(0,"M"),label="Inquadra il QR con il telefono";
  try {qr.addData(new URL(row.map_url).href);qr.make();}
  catch {qr=qrcode(0,"M");qr.addData("https://epocarpc.com/itinerari/"+row.slug);qr.make();label="QR della scheda con il link alla mappa";}
  const count=qr.getModuleCount(),size=Math.max(30,(count+8)*0.3),cell=size/(count+8);room(size+7);
  doc.setFillColor(255,255,255);doc.rect(left,y,size,size,"F");doc.setFillColor(0,0,0);
  for(let r=0;r<count;r++)for(let c=0;c<count;c++)if(qr.isDark(r,c))doc.rect(left+(c+4)*cell,y+(r+4)*cell,cell,cell,"F");
  doc.setFont("Inter","bold");doc.setFontSize(10);doc.setTextColor(...burgundy);doc.textWithLink("Apri il percorso sulla mappa",left+size+6,y+7,{url:row.map_url});
  doc.setFont("Inter","normal");doc.setFontSize(8);doc.setTextColor(35);doc.text(label,left+size+6,y+15);y+=size+7;
 }
 title("Descrizione del percorso");for(const paragraph of itineraryText(row.content))text(paragraph);
 if(row.stops.length){title("Le tappe");row.stops.forEach((stop,i)=>{room(22);text(`${i+1}. ${stop.name}`,11,true);if(stop.location)text(stop.location,9);if(stop.description)text(stop.description);if(stop.map_url)mapLink(stop.map_url,"Mappa della tappa");y+=3;});}
 function mapLink(url:string,label:string){room(9);doc.setFont("Inter","normal");doc.setFontSize(9);doc.setTextColor(...burgundy);doc.textWithLink(label,left,y,{url});y+=9;}
 if(row.recommendations?.length){title("Dove mangiare ed esperienze");for(const item of row.recommendations){room(25);text(itineraryRecommendationCategories[item.category],8);text(item.name,11,true);if(item.location)text(item.location,9);if(item.description)text(item.description);if(item.map_url)mapLink(item.map_url,"Apri sulla mappa");y+=3;}}
 const publicUrl="https://epocarpc.com/itinerari/"+row.slug;
 room(20);y+=3;mapLink(publicUrl,"Consulta la scheda aggiornata su epocarpc.com");
 const pages=doc.getNumberOfPages(),date=(options.now ?? new Date()).toLocaleDateString("it-IT",{timeZone:"Europe/Rome"});
 for(let i=1;i<=pages;i++){doc.setPage(i);doc.setDrawColor(210,201,195);doc.line(left,282,192,282);doc.setFont("Inter","normal");doc.setFontSize(8);doc.setTextColor(100);doc.text("EPOCAR · epocarpc.com · "+date,left,288);doc.text(`Pagina ${i} di ${pages}`,192,288,{align:"right"});}
 return doc;
}
export async function downloadItineraryPdf(row:Itinerary){
 const doc=await buildItineraryPdf(row);doc.save("Epocar_Itinerario_"+row.slug+".pdf");
}
