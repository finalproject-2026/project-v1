import { SpotMap } from "../src/map/spot-map";
import { TripPlanner } from "../src/trip-planner";

export default function Home() {
  return (
    <main className="guide">
      <header className="guide-header">
        <h1>Chandrapur Travel Guide</h1>
        <TripPlanner />
      </header>
      <SpotMap />
    </main>
  );
}
