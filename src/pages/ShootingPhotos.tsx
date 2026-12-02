import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import PageMeta from "@/components/PageMeta";
import ShootingPhotoManager from "@/components/shooting/ShootingPhotoManager";
export default function ShootingPhotos(){
 return <><PageMeta path="/shooting/foto" title="Foto shooting | EPOCAR" description="Area riservata per la preparazione e la consegna delle fotografie."/><Navbar/>
  <main className="container min-h-screen max-w-7xl px-3 pb-16 pt-28 sm:px-6"><ShootingPhotoManager/></main><Footer/></>;
}
