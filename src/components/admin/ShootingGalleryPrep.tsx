import { useState } from "react";
import ShootingPhotoManager from "@/components/shooting/ShootingPhotoManager";
import LegacyShootingGalleryPrep from "./LegacyShootingGalleryPrep";
export default function ShootingGalleryPrep(props: Parameters<typeof LegacyShootingGalleryPrep>[0]) {
 const [legacy,setLegacy] = useState(false);
 return <div className="space-y-6"><ShootingPhotoManager initialDay={props.day}/><details className="border p-4" onToggle={e=>setLegacy(e.currentTarget.open)}><summary className="cursor-pointer font-semibold">Consegne precedenti su Supabase</summary><p className="my-3 text-sm">Consulta e gestisci le foto del sistema precedente. Questi caricamenti usano ancora lo spazio Supabase.</p>{legacy && <LegacyShootingGalleryPrep {...props}/>}</details></div>;
}
