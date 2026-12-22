import { Link } from "react-router-dom";
import { ArrowRight, Compass } from "lucide-react";
import Terrain from "../Terrain";
import { usePageTitle } from "../hooks";

export default function NotFound() {
  usePageTitle("Off the route \u00B7 Margarakshak");
  return (
    <section className="nf lp-hero">
      <Terrain interactive seed={31} />
      <div className="lp-wrap lp-above nf-in">
        <span className="nf-ico"><Compass size={30} aria-hidden="true" /></span>
        <h1 className="lp-h1 lp-h1-sm">This path is not on the map.</h1>
        <p className="lp-lede">The page you were looking for does not exist, or it has moved. Head back to the start and pick the route from there.</p>
        <div className="lp-actions">
          <Link to="/" className="lp-btn lp-btn-light lp-btn-lg" data-magnet>Go to the home page <ArrowRight size={18} aria-hidden="true" /></Link>
          <Link to="/dashboard" className="lp-btn lp-btn-outline lp-btn-lg" data-magnet>Open dashboard</Link>
        </div>
      </div>
    </section>
  );
}
