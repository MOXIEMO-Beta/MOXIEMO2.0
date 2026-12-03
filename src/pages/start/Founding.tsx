import { useEffect, useState } from "react";
import { MoxieAvatar } from "@/components/MoxieAvatar";
import { HeroFounding } from "./HeroFounding";
import { Reveal, Kicker } from "./SectionParts";
import { supabase } from "@/integrations/supabase/client";

const TOTAL_SEATS = 100;

function useSeatCount() {
  const [taken, setTaken] = useState<number | null>(null);
  useEffect(() => {
    supabase
      .from("reservations")
      .select("id", { count: "exact", head: true })
      .then(({ count }) => setTaken(count ?? 0));
  }, []);
  return taken;
}

export function Founding() {
  const taken = useSeatCount();
  const remaining = taken !== null ? TOTAL_SEATS - taken : null;
  const isFull = remaining !== null && remaining <= 0;

  return (
    <section id="founding" className="start-section">
      <div className="start-section-inner">
        <Reveal>
          <div className="start-founding-card start-section-row">
            <div className="start-column">
              <Kicker number="05">Claim your founding access</Kicker>
              <h2>100 founding seats. 50% off for life.</h2>
              <p className="start-section-body">
                MOXIEMO is built for founders and business owners who want something more useful than yet another marketing tool.
                I am opening 100 founding seats at half price, locked for life. When they are gone, they are gone.
              </p>
              <HeroFounding entry="section" />
            </div>
            <div className="start-founding-art" aria-hidden="true">
              <div className="start-section-float">
                <MoxieAvatar pose="cheer" size={200} decorative loading="lazy" />
              </div>
              <div className="start-seat-grid">
                {Array.from({ length: TOTAL_SEATS }, (_, index) => (
                  <span
                    key={index}
                    className={`start-seat-square start-seat-diagonal-${Math.floor(index / 10) + index % 10}${taken !== null && index < taken ? " start-seat-taken" : ""}`}
                  />
                ))}
              </div>
              {isFull ? (
                <p className="start-seat-caption">
                  All 100 founding seats are taken.
                </p>
              ) : taken !== null ? (
                <p className="start-seat-caption">
                  <strong>{taken} of {TOTAL_SEATS}</strong> seats claimed.<br />
                  <em>50% off, for life.</em>
                </p>
              ) : (
                <p className="start-seat-caption">
                  100 founding seats.<br />
                  <em>50% off, for life.</em>
                </p>
              )}
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
