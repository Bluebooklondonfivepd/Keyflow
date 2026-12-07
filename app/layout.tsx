import type { Metadata } from "next";
import "./style.css";
export const metadata: Metadata = {title:"KeyFlow AI — Piano Studio",description:"Turn any song into a piano tutorial. Discover music, transcribe recordings and create piano covers."};
export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="en"><body>{children}</body></html>;
}
