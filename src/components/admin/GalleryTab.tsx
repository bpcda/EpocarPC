import { galleryPreview, galleryThumbnail } from "@/lib/gallery-media";
import { collectPages } from "@/lib/pagination";
import { useState, useRef, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Plus, Trash2, Upload, X, Image as ImageIcon, GripVertical, Search, Eye, EyeOff } from "lucide-react";

interface GalleryImage {
  id: string;
  image_url: string;
  thumbnail_url?: string | null;
  alt_text: string | null;
  sort_order: number;
  uploaded_by: string | null;
  created_at: string;
}

interface GalleryTabProps {
  userId?: string;
}

const todayISO = () => new Date().toISOString().slice(0, 10);
const daysAgoISO = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
};

export default function GalleryTab({ userId }: GalleryTabProps) {
  const uploadKeys = useRef(new WeakMap<File,string>());
  const [message,setMessage] = useState("");
  const [error,setError] = useState("");
  const [images, setImages] = useState<GalleryImage[]>([]);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [rangeFrom, setRangeFrom] = useState<string>(daysAgoISO(30));
  const [rangeTo, setRangeTo] = useState<string>(todayISO());
  const [revealed, setRevealed] = useState(false);
  const [rangeLoading, setRangeLoading] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [altText, setAltText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);

  // Only ask for the row count — no image URLs, no bucket reads.
  const fetchCount = async () => {
    const { count, error } = await supabase
      .from("gallery_images")
      .select("id", { count: "exact", head: true });
    if (error) {setError("Conteggio non disponibile. Riprova.");return;}
    setTotalCount(count ?? 0);
  };

  // Fetch only rows whose created_at falls inside the requested window.
  const fetchRange = async () => {
    if (!rangeFrom || !rangeTo) return;
    if(rangeFrom>rangeTo){setError("La data iniziale deve precedere quella finale.");return;}
    setRangeLoading(true);
    const fromISO = new Date(`${rangeFrom}T00:00:00`).toISOString();
    const toISO = new Date(`${rangeTo}T23:59:59.999`).toISOString();
    setError("");
    try {
      const data = await collectPages((from,to) => supabase.from("gallery_images")
        .select("id,image_url,thumbnail_url,alt_text,sort_order,uploaded_by,created_at")
        .gte("created_at",fromISO).lte("created_at",toISO).order("created_at",{ascending:false}).order("id").range(from,to));
      setImages(data as unknown as GalleryImage[]);setRevealed(true);
    } catch {setError("Immagini non disponibili. Verifica la connessione e riprova.");}
    finally {setRangeLoading(false);}

  };

  useEffect(() => { fetchCount(); }, []);

  const handleFileSelect = (newFiles: File[]) => {
    const imageFiles = newFiles.filter(f => f.type.startsWith("image/"));
    setFiles(prev => [...prev, ...imageFiles]);
    setPreviews(prev => [...prev, ...imageFiles.map(f => URL.createObjectURL(f))]);
  };

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    handleFileSelect(Array.from(e.dataTransfer.files));
  }, []);

  const removeFile = (index: number) => {
    URL.revokeObjectURL(previews[index]);
    setFiles(prev => prev.filter((_, i) => i !== index));
    setPreviews(prev => prev.filter((_, i) => i !== index));
  };

  // Per-file UUIDs make retries safe without requiring Storage UPDATE permissions.
  const alreadyUploaded = (error: unknown) => typeof error === "object" && error !== null &&
    (("status" in error && error.status === 409) || ("statusCode" in error && String(error.statusCode) === "409"));
  const uploadAndSave = async () => {
    if (loading) return;
    setLoading(true);setError("");setMessage("");
    const uploaded: number[] = [];
    try {
      const {data:last,error:lastError} = await supabase.from("gallery_images").select("sort_order").order("sort_order",{ascending:false}).limit(1);
      if (lastError) throw new Error("unavailable");
      for (let i=0;i<files.length;i++) {
        const file=files[i], ext=file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g,"") || "img";
        const folder = uploadKeys.current.get(file) ?? crypto.randomUUID();uploadKeys.current.set(file,folder);
        const existing=await supabase.from("gallery_images").select("id").eq("id",folder).maybeSingle();
        if(existing.error)throw new Error("unavailable");
        if(existing.data){uploaded.push(i);continue;}
        const original = `${folder}/original.${ext}`, thumbnail = `${folder}/thumb.webp`;
        const thumb = await galleryThumbnail(file).catch(()=>{throw new Error("image_format");});
        const first=await supabase.storage.from("gallery").upload(original,file,{contentType:file.type,cacheControl:"300"});
        if(first.error && !alreadyUploaded(first.error)) throw new Error("upload");
        const second=await supabase.storage.from("gallery").upload(thumbnail,thumb,{contentType:thumb.type,cacheControl:"300"});
        if(second.error && !alreadyUploaded(second.error)) throw new Error("upload");
        const image_url=supabase.storage.from("gallery").getPublicUrl(original).data.publicUrl;
        const thumbnail_url=supabase.storage.from("gallery").getPublicUrl(thumbnail).data.publicUrl;
        const result=await supabase.from("gallery_images").insert({id:folder,image_url,thumbnail_url,alt_text:altText||null,sort_order:(last?.[0]?.sort_order??-1)+1+i,uploaded_by:userId||null} as never);
        if(result.error) {
          // An uncertain metadata write must be checked before removing files or retrying.
          const check=await supabase.from("gallery_images").select("id").eq("id",folder).maybeSingle();
          if(check.error) throw new Error("uncertain");
          if(!check.data)throw new Error("uncertain");
        }
        uploaded.push(i);
      }
      setMessage(`${uploaded.length} immagini caricate. Le anteprime pubbliche si aggiornano entro 5 minuti.`);
      setAltText("");setDialogOpen(false);
    } catch(cause) {setError(cause instanceof Error && cause.message === "image_format" ? "Questa immagine non è leggibile dal browser. Prova una copia JPG, PNG o WebP; i file selezionati restano qui." : "Caricamento non completato. I file non confermati restano selezionati; verifica l’elenco prima di riprovare.");}
    finally {
      uploaded.forEach(i=>URL.revokeObjectURL(previews[i]));
      setFiles(previous=>previous.filter((_,i)=>!uploaded.includes(i)));setPreviews(previous=>previous.filter((_,i)=>!uploaded.includes(i)));
      setLoading(false);void fetchCount();if(revealed)void fetchRange();
    }
  };

  const handleDelete = async (img: GalleryImage) => {
    if (!confirm("Eliminare questa immagine dalla gallery?")) return;
    setLoading(true);setError("");setMessage("");
    try {
      const result=await supabase.from("gallery_images").delete().eq("id",img.id).select("id").single();
      if(result.error)throw new Error("delete");
      setImages(previous=>previous.filter(row=>row.id!==img.id));
      const paths=[img.image_url,img.thumbnail_url].filter((value):value is string=>!!value).flatMap(value=>{
        try {const url=new URL(value);const base=new URL(import.meta.env.VITE_SUPABASE_URL);const prefix="/storage/v1/object/public/gallery/";return url.origin===base.origin&&url.pathname.startsWith(prefix)?[decodeURIComponent(url.pathname.slice(prefix.length))]:[];}catch{return [];}
      });
      const removed=paths.length?await supabase.storage.from("gallery").remove(paths):{error:null};
      setMessage(removed.error?"Immagine ritirata. Alcuni file richiedono una verifica della pulizia.":"Immagine ritirata. Le anteprime già caricate possono restare visibili fino al prossimo aggiornamento.");
      void fetchCount();
    }catch{setError("Eliminazione non confermata. Aggiorna l’elenco prima di riprovare.");}
    finally{setLoading(false);}

  };

  return (
    <>
      {message && <p role="status" className="mb-4 border-l-2 border-primary pl-3">{message}</p>}
      {error && <p role="alert" className="mb-4 border border-destructive/40 p-3">{error}</p>}
      <div className="flex flex-wrap gap-3 items-center justify-between mb-6">
        <Dialog open={dialogOpen} onOpenChange={(open) => {
          if(loading)return;
          setDialogOpen(open);
          if (!open) { previews.forEach(url=>URL.revokeObjectURL(url)); setFiles([]); setPreviews([]); setAltText(""); }
        }}>
          <DialogTrigger asChild>
            <Button size="sm"><Plus className="h-4 w-4 mr-1" />Aggiungi immagini</Button>
          </DialogTrigger>
          <DialogContent className="max-w-lg w-[calc(100%-1rem)] max-h-[90dvh] flex flex-col" onDragOver={(e) => e.preventDefault()} onDrop={(e) => e.preventDefault()}>
            <DialogHeader>
              <DialogTitle className="font-headline">Carica immagini</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 mt-2 overflow-y-auto flex-1 pr-1">
              <div role="button" tabIndex={0} aria-label="Seleziona immagini per la gallery" onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();event.currentTarget.click();}}}
                onDrop={handleDrop}
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onClick={() => {
                  const input = document.createElement("input");
                  input.type = "file";
                  input.accept = "image/*";
                  input.multiple = true;
                  input.onchange = (e) => {
                    const selected = (e.target as HTMLInputElement).files;
                    if (selected) handleFileSelect(Array.from(selected));
                  };
                  input.click();
                }}
                className={`border-2 border-dashed rounded-md p-8 text-center cursor-pointer transition-colors ${
                  dragging ? "border-accent bg-accent/5" : "border-border hover:border-muted-foreground"
                }`}
              >
                <div className="flex flex-col items-center gap-2">
                  {dragging ? <Upload className="h-8 w-8 text-accent" /> : <ImageIcon className="h-8 w-8 text-muted-foreground" />}
                  <p className="text-sm text-muted-foreground">
                    {dragging ? "Rilascia qui" : "Trascina immagini o clicca per selezionare"}
                  </p>
                </div>
              </div>

              {previews.length > 0 && (
                <div className="grid grid-cols-3 gap-2">
                  {previews.map((p, i) => (
                    <div key={i} className="relative rounded-md overflow-hidden border border-border">
                      <img src={p} alt="" className="w-full h-24 object-cover" />
                      <button
                        type="button"
                        aria-label={`Rimuovi ${files[i]?.name || "immagine"}`} onClick={() => removeFile(i)}
                        className="absolute top-1 right-1 bg-foreground/70 text-background rounded-full p-0.5 hover:bg-foreground"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <Input
                aria-label="Testo alternativo" placeholder="Testo alternativo (opzionale)"
                value={altText}
                onChange={(e) => setAltText(e.target.value)}
              />

              {error && <p role="alert" className="text-sm">{error}</p>}
              {files.length>0 && <p className="text-sm text-muted-foreground">{(files.reduce((sum,file)=>sum+file.size,0)/1024/1024).toFixed(1)} MB di foto selezionate.</p>}
              <Button className="w-full" onClick={uploadAndSave} disabled={files.length === 0 || loading}>
                {loading ? "Caricamento..." : `Carica ${files.length} immagin${files.length === 1 ? "e" : "i"}`}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {/* Count + range picker: no thumbnails until admin explicitly asks */}
      <div className="border border-border bg-card p-4 mb-4">
        <div className="flex items-center justify-between gap-4 flex-wrap mb-4">
          <div className="flex items-center gap-2 text-sm">
            <ImageIcon className="h-4 w-4 text-muted-foreground" />
            <span className="font-medium">
              {totalCount === null
                ? "Conteggio in corso…"
                : `${totalCount} immagin${totalCount === 1 ? "e" : "i"} nella gallery`}
            </span>
            <span className="text-xs text-muted-foreground">
              (non visualizzate per ridurre le richieste al bucket)
            </span>
          </div>
          {revealed && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => { setImages([]); setRevealed(false); }}
            >
              <EyeOff className="h-4 w-4 mr-1" /> Nascondi
            </Button>
          )}
        </div>

        <div className="flex items-end gap-2 flex-wrap">
          <div className="flex flex-col">
            <label className="text-xs uppercase tracking-wider text-muted-foreground mb-1">Dal</label>
            <Input type="date" aria-label="Immagini dal" value={rangeFrom} max={rangeTo} onChange={(e) => setRangeFrom(e.target.value)} className="w-44" />
          </div>
          <div className="flex flex-col">
            <label className="text-xs uppercase tracking-wider text-muted-foreground mb-1">Al</label>
            <Input type="date" aria-label="Immagini al" value={rangeTo} min={rangeFrom} max={todayISO()} onChange={(e) => setRangeTo(e.target.value)} className="w-44" />
          </div>
          <Button size="sm" onClick={fetchRange} disabled={rangeLoading || !rangeFrom || !rangeTo}>
            {rangeLoading ? (
              "Caricamento…"
            ) : (
              <><Eye className="h-4 w-4 mr-1" /> Carica intervallo</>
            )}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground mt-2">
          Suggerimento: seleziona un intervallo ristretto per limitare le immagini scaricate.
        </p>
      </div>

      {!revealed ? null : images.length === 0 ? (
        <p className="text-muted-foreground text-sm py-12 text-center">
          Nessuna immagine caricata in questo intervallo.
        </p>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {images.map((img) => (
            <div key={img.id} className="group relative rounded-md overflow-hidden border border-border aspect-square">
              <img
                src={galleryPreview(img)}
                alt={img.alt_text || ""}
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-foreground/0 group-hover:bg-foreground/40 transition-colors duration-200 flex items-center justify-center">
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={loading} aria-label={`Elimina ${img.alt_text || "immagine"}`} className="opacity-100 text-background hover:text-background hover:bg-destructive/80"
                  onClick={() => handleDelete(img)}
                >
                  <Trash2 className="h-5 w-5" />
                </Button>
              </div>
              {img.alt_text && (
                <div className="absolute bottom-0 left-0 right-0 bg-foreground/60 text-background text-xs px-2 py-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  {img.alt_text}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
