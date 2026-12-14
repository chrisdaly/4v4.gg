import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { StoryPack, PackExplorer, Exchange, LEAVES } from "../../components/OffTopicPack";
import story from "../../lib/data/offTopicStory.json";
import "../../styles/pages/Blog.css";
import "../../styles/pages/blog/OffTopic.css";

/**
 * Blog post: what the 4v4 lobby talks about when it isn't talking about the
 * game, from a full read of its chat, Feb 8 to Nov 16 2026.
 *
 * The argument: the same few hundred people are there every night. They brag,
 * call each other virgins who live with their mums, and fight about where
 * they're from; they check on the ones under missile fire; they answer news,
 * not conditions (nobody asks after the baby or the chemo); but they notice
 * when you come back. You didn't pick them. They're who was online.
 *
 * How the exchanges were found: every session of chat (split at gaps of four
 * minutes) was read by Haiku, which marked any exchange between two or more
 * people about life outside the game, down to one question and one answer.
 * Sonnet confirmed each, tagged its topic and picked quotes, and each quote
 * was matched back to the archive word for word. Slurs and fights are kept;
 * phone numbers, links and real names are not. Against an earlier hand-read
 * sample the full read missed about one in eight, so the count is a floor.
 * Build scripts live outside the repo (session scratchpad: packfull.py,
 * story6_apply.py, export_site.py).
 *
 * Numbers in the copy: 1,221 people and "8 in 10 regulars" (30+ chat days) are
 * from the relay archive with the May 21 to Jun 10 outage excluded; "about
 * four per 1,000 messages" is 4.4 exchanges per 1,000; virgin 88 messages from
 * 37 people, living with mum or parents 113; insults 9.5 per 100 quoted lines
 * in love-and-partners exchanges against 1.3 in religion; 168 absences of 21+
 * days by regulars with 40+ chat days, about 8 of which drew a "where is".
 * Story excerpts are verified line by line against the archive.
 */

const total = LEAVES.length.toLocaleString("en-US");

function Step({ s, i, active, stepRef }) {
  return (
    <div className={`nt-step${active ? " nt-step--on" : ""}`} ref={stepRef} data-i={i}>
      {s.tag && (
        <div className="nt-tag"><i style={{ background: s.tag.color }} />{s.tag.label}</div>
      )}
      {s.ps.map((p, j) => <p key={j}>{p.replace("{total}", total)}</p>)}
      {s.blocks.map((b, j) => (b.ex ? <Exchange key={j} rows={b.ex.rows} when={b.ex.when} /> : <p key={j}>{b.p}</p>))}
    </div>
  );
}

/**
 * Pins the chart while its section is on screen. CSS sticky can't do it here:
 * App.css gives <body> overflow-x: hidden, which makes body the sticky
 * container, and body never scrolls (the page scrolls on <html>). So the chart
 * sits in a slot spanning the story and switches between before, pinned
 * (position: fixed) and after.
 */
function usePin(slotRef, chartRef) {
  useEffect(() => {
    const place = () => {
      const slot = slotRef.current;
      const chart = chartRef.current;
      if (!slot || !chart) return;
      const r = slot.getBoundingClientRect();
      const top = window.innerWidth <= 900 ? 56 : window.innerHeight * 0.08;
      const h = chart.offsetHeight;
      let mode = "before";
      if (r.bottom - h <= top) mode = "after";
      else if (r.top <= top) mode = "pinned";
      chart.dataset.pin = mode;
      chart.style.left = mode === "pinned" ? `${r.left}px` : "";
      chart.style.width = mode === "pinned" ? `${r.width}px` : "";
      chart.style.top = mode === "pinned" ? `${top}px` : "";
    };
    place();
    window.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [slotRef, chartRef]);
}

export default function NotTalkingAboutWarcraft() {
  const [active, setActive] = useState(0);
  const refs = useRef([]);
  const slotRef = useRef(null);
  const chartRef = useRef(null);
  usePin(slotRef, chartRef);
  useEffect(() => {
    const io = new IntersectionObserver(
      (es) => es.forEach((e) => { if (e.isIntersecting) setActive(+e.target.dataset.i); }),
      { rootMargin: "-45% 0px -45% 0px" }
    );
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <article className="bl-section nt-article">
      <div className="bl-content">
        <Link to="/blog" className="bl-back">&larr; Blog</Link>
        <div className="bl-card-tags nt-tags">
          <span className="bl-card-tag">chat</span>
          <span className="bl-card-tag">community</span>
          <span className="bl-card-tag">dataviz</span>
        </div>
        <h1 className="bl-article-title">What We Talk About When We&rsquo;re Not Talking About Warcraft</h1>
        <div className="nt-date"><span className="bl-card-tag">November 2026</span></div>
        <p className="nt-lede">
          Between games, the 4v4 lobby talks about everything else: salaries,
          mums, missiles, God, babies, the World Cup, and which of them is a
          virgin. This is nine months of it, from the people who queue together
          every night.
        </p>
      </div>

      <section className="nt-scrolly">
        <div className="nt-slot" ref={slotRef}>
          <div className="nt-stick" ref={chartRef}>
            <StoryPack step={story[active]} />
          </div>
        </div>
        <div className="nt-steps">
          {story.map((s, i) => (
            <Step key={i} s={s} i={i} active={i === active} stepRef={(el) => (refs.current[i] = el)} />
          ))}
        </div>
      </section>

      <div className="bl-content nt-close">
        <p>
          Hardly anyone in the lobby would call it a community. They'd call it a queue,
          and then complain about how long it takes. Most of them spend more
          evenings with each other than with most of the people in their phones,
          and they would deny this under oath. Like it or not, these are their
          people.
        </p>
        <p>
          Every night, for hours, the same names, telling each other to uninstall
          and then not uninstalling.
        </p>
      </div>

      <div className="nt-wide">
        <h2>All of them</h2>
        <PackExplorer start="does the sun get min wage" />
        <p className="nt-foot">
          How this was made: every line of lobby chat from February 8 to November
          16, 2026, about half a million, was read by a language model in sessions
          split at gaps of four minutes or more. Any exchange between two or more
          people about life outside the game was marked, down to one question and
          one answer. A second model checked each one, tagged its topic and picked
          the quotes, and every quote was matched back to the archive word for
          word. Chat from May 21 to June 10 was not saved. Against an earlier
          hand-read sample the read missed about one in eight, so this is a floor.
          Quotes are as typed. Phone numbers and links are left out.
        </p>
      </div>
    </article>
  );
}
