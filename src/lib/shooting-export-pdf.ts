import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import regular from "@/assets/pdf/Inter-Regular.ttf?url";
import semibold from "@/assets/pdf/Inter-Semibold.ttf?url";
import logo from "@/assets/logo-epocar.png";
import { shootingExportHeaders, shootingExportTitle, type ShootingExportRow, type ShootingExportScope } from "./shooting-export";

let resources: Promise<string[]> | undefined;
async function resource(url:string) {
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
 try {
  const response=await fetch(url,{signal:controller.signal});
  if(!response.ok) throw new Error("Risorse PDF non disponibili. Riprova.");
  const bytes=new Uint8Array(await response.arrayBuffer());let binary="";
  for(let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(binary);
 } finally {clearTimeout(timer);}
}
export async function buildShootingPdf(rows:ShootingExportRow[],scope:ShootingExportScope,now=new Date()) {
 if(!rows.length) throw new Error("Nessuna prenotazione da esportare.");
 if(!resources) resources=Promise.all([regular,semibold,logo].map(resource)).catch(e=>{resources=undefined;throw e;});
 const [normal,bold,logoData]=await resources;
 const doc=new jsPDF({orientation:"landscape",unit:"mm",format:"a4",putOnlyUsedFonts:true});
 doc.addFileToVFS("Inter-Regular.ttf",normal);doc.addFont("Inter-Regular.ttf","Inter","normal");
 doc.addFileToVFS("Inter-Semibold.ttf",bold);doc.addFont("Inter-Semibold.ttf","Inter","bold");
 doc.setProperties({title:"Epocar · Prenotazioni shooting",author:"Associazione EPOCAR",creator:"Epocar"});
 const burgundy:[number,number,number]=[77,29,27];
 const date=now.toLocaleString("it-IT",{timeZone:"Europe/Rome",dateStyle:"short",timeStyle:"short"});
 autoTable(doc,{
  startY:37,margin:{left:12,right:12,top:37,bottom:15},
  head:[shootingExportHeaders],body:rows.map(row=>row.values),
  styles:{font:"Inter",fontSize:8.5,textColor:30,cellPadding:2.4,overflow:"linebreak",valign:"top"},
  headStyles:{fillColor:burgundy,textColor:255,fontStyle:"bold"},
  alternateRowStyles:{fillColor:[245,242,239]},columnStyles:Object.fromEntries([23,26,32,32,22,26,45,25,24,18].map((width,i)=>[i,{cellWidth:width}])),
  didDrawPage:()=>{
   doc.setFillColor(...burgundy);doc.rect(0,0,297,29,"F");
   doc.setFillColor(255,255,255);doc.circle(22,14.5,9,"F");
   doc.addImage("data:image/png;base64,"+logoData,"PNG",14,6.5,16,16);
   doc.setFont("Inter","bold");doc.setFontSize(15);doc.setTextColor(255);doc.text("EPOCAR · SHOOTING",37,12);
   doc.setFont("Inter","normal");doc.setFontSize(9);doc.text(shootingExportTitle(scope),37,20);
   doc.setFontSize(8);doc.text("Prenotazioni: "+rows.length+" · "+date,285,20,{align:"right"});
  },
 });
 const pages=doc.getNumberOfPages();
 for(let i=1;i<=pages;i++){doc.setPage(i);doc.setFont("Inter","normal");doc.setFontSize(8);doc.setTextColor(100);
  doc.text("EPOCAR · Uso organizzativo",12,203);doc.text(`Pagina ${i} di ${pages}`,285,203,{align:"right"});}
 return doc;
}
