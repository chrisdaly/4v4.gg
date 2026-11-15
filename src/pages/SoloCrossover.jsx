import React from "react";
import { PageLayout } from "../components/PageLayout";
import { PageHero } from "../components/ui";
import SoloConvergence from "../components/SoloConvergence";
import HeroModeSplit from "../components/HeroModeSplit";
import "../styles/pages/SoloCrossover.css";
import "../styles/pages/blog/DemonHunter.css";

/** Preview page for the solo-to-4v4 convergence chart. */
export default function SoloCrossover() {
  return (
    <PageLayout>
      <PageHero eyebrow="Analysis" title="Solo crossover" />
      <SoloConvergence />
      <div style={{ height: "var(--space-12)" }} />
      <HeroModeSplit />
    </PageLayout>
  );
}
