import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { site } from "../siteConfig";
import { usePageTitle } from "../hooks";

function Contact() {
  return site.contactEmail
    ? <a className="lp-textlink" href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>
    : <a className="lp-textlink" href={site.github} target="_blank" rel="noopener noreferrer">the project&rsquo;s GitHub page</a>;
}

function LegalShell({ title, intro, sections, summary }) {
  usePageTitle(`${title} \u00B7 Margarakshak`);
  const [active, setActive] = useState(sections[0]?.id);
  const body = useRef(null);
  useEffect(() => {
    const els = sections.map((s) => document.getElementById(s.id)).filter(Boolean);
    if (typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setActive(e.target.id)), { rootMargin: "-20% 0px -70% 0px" });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [sections]);
  return (
    <div className="lg">
      <section className="lp-pagehead">
        <div className="lp-wrap">
          <Link to="/" className="lp-back"><ArrowLeft size={16} aria-hidden="true" />Back to home</Link>
          <h1 className="lp-h1 lp-h1-sm">{title}</h1>
          <p className="lp-lede">Last updated {site.policyUpdated}</p>
        </div>
      </section>
      <section className="lp-sec lp-white lg-main">
        <div className="lp-wrap lg-grid">
          <nav className="lg-toc" aria-label="On this page">
            <b>On this page</b>
            {sections.map((s) => <a key={s.id} href={`#${s.id}`} className={active === s.id ? "is-active" : ""} aria-current={active === s.id ? "true" : undefined}>{s.title}</a>)}
          </nav>
          <article className="lg-body" ref={body}>
            <p className="lg-intro">{intro}</p>
            {summary && (
              <ul className="lg-short" aria-label="In short">
                {summary.map(([t, b]) => <li key={t} data-spot><b>{t}</b><span>{b}</span></li>)}
              </ul>
            )}
            {sections.map((s) => (
              <section key={s.id} id={s.id}>
                <h2>{s.title}</h2>
                {s.body}
              </section>
            ))}
          </article>
        </div>
      </section>
    </div>
  );
}

export function Privacy() {
  const d = site.retentionDays;
  const sections = [
    {
      id: "collect", title: "What we collect",
      body: (<>
        <p>Margarakshak collects only what a monitored trip needs.</p>
        <ul>
          <li><b>Account.</b> Your email address and name. If you sign in with Google, the name and picture on that profile.</li>
          <li><b>Travel card.</b> Full name, mobile number, an ID document (an image or PDF) and, if you enter it, the ID number; trip dates, planned places and route, transport mode, companions, and at least three emergency contacts with their names and phone numbers. We also keep the result of the document check, meaning whether the text on the file agreed with what you typed.</li>
          <li><b>Location during an active trip.</b> Latitude, longitude, accuracy, speed and time, about every few seconds while tracking is on, including with the screen off. Each fix is linked to the travel card for that trip.</li>
          <li><b>Device status.</b> With each fix, the phone&rsquo;s battery level, whether it is charging or in battery saver, and the network type and quality. We also record short events such as tracking started or stopped, voice SOS armed or triggered, a fall detected and the app starting, so that a deliberate stop can be told apart from a silence.</li>
          <li><b>Alerts and replies.</b> An SOS, however it was triggered, with its position and time, and any &ldquo;I&rsquo;m OK&rdquo; or &ldquo;I need help&rdquo; reply you send to a check-in.</li>
        </ul>
        <p><b>What we do not collect.</b> We do not record or upload audio. The secret phrase for voice SOS is stored only on your phone, and the server only learns whether voice SOS is switched on. We do not read your address book.</p>
      </>),
    },
    {
      id: "use", title: "How we use it",
      body: (<>
        <ul>
          <li>To show your position to the people you chose and to authorised administrators, and to raise alerts when you ask for help or when your trip shows signs of trouble.</li>
          <li>To compute a safety reading for the trip from your activity, route, nearby hazard zones, how isolated the area is, the time of day and the quality of the GPS fix.</li>
          <li>To check that the text on your ID agrees with what you typed, and to look up risks and emergency services near your planned places.</li>
          <li>To write incident briefs and check-in messages. These are produced from templates first; a language model may then reword them without receiving phone numbers or names.</li>
        </ul>
        <p>We do not sell personal data and we do not use it for advertising.</p>
      </>),
    },
    {
      id: "see", title: "Who can see it",
      body: (<>
        <ul>
          <li><b>You</b> can see everything on your own travel cards.</li>
          <li><b>A family tracker</b> is someone you gave your Card ID. They see your live location during the trip, your name, dates, places and status. They cannot see your mobile number, ID document, companions or emergency contacts. Their access ends when your trip ends.</li>
          <li><b>Administrators</b> are authorised tourism or police staff. They can see travel cards, including the uploaded ID document, locations, alerts and incidents. Their actions on alerts and incidents are stored with the reason they give.</li>
          <li><b>Emergency contacts</b> receive an SMS from your phone, with a map link, if you trigger an SOS without a data connection.</li>
        </ul>
        <p>If an incident is escalated, an administrator may send an E-FIR to a police station. That report can include details from your travel card.</p>
      </>),
    },
    {
      id: "providers", title: "Service providers",
      body: (<>
        <p>Margarakshak relies on other services to run. Each receives only what it needs.</p>
        <ul>
          <li><b>Supabase</b> hosts the database, sign-in, file storage and server functions.</li>
          <li><b>Render</b> hosts the scoring and incident service.</li>
          <li><b>An AI model provider</b> (currently Groq or Google, set by configuration) rewords incident briefs and check-in messages. It does not receive phone numbers or names. If text cannot be read from an uploaded ID by ordinary text extraction or OCR, one image of that file may be sent to a vision model to transcribe it. The returned text is not stored or logged.</li>
          <li><b>Map and hazard sources</b> such as Geoapify, Open-Meteo, NASA EONET, OpenStreetMap Overpass, NDMA SACHET and GDACS receive coordinates or place names to answer a lookup. They are not told who you are.</li>
          <li><b>Mobile carriers and any SMS gateway</b> carry the text messages you send in an SOS.</li>
        </ul>
      </>),
    },
    {
      id: "keep", title: "How long we keep it",
      body: (<>
        <p>A travel card is deleted {d} days after its trip ends. The ID file is removed from storage first, and only then is the card removed. Its location history and safety readings are deleted with it. If the file cannot be removed, the card is kept and the deletion is retried, so an ID image is never left behind.</p>
        <p>Alerts and incidents stay as records of what happened, but they are no longer linked to the deleted card. Your account details stay until you ask us to delete them. Unsent location fixes wait on your phone until they can be uploaded. Our providers may keep backups for a short time after deletion.</p>
      </>),
    },
    {
      id: "security", title: "How we protect it",
      body: (<>
        <ul>
          <li>ID documents sit in a private storage bucket, in a folder that belongs to you.</li>
          <li>Database rules decide who can read each row, so the checks do not depend on the browser. Administrator-only actions are verified on the server.</li>
          <li>Data travels over encrypted connections.</li>
        </ul>
        <p>Margarakshak relies on its providers&rsquo; built-in protection and does not add its own end-to-end encryption layer. No system is perfectly secure.</p>
      </>),
    },
    {
      id: "choices", title: "Your choices",
      body: (<>
        <ul>
          <li>You can stop sharing your location at any time from the app, and withdraw any permission in Android settings.</li>
          <li>You can delete a travel card in the app.</li>
          <li>You can ask us to access, correct or delete your personal data, or to export it. If you are in India, the Digital Personal Data Protection Act, 2023 gives you these rights, along with the right to a grievance response.</li>
        </ul>
        <p>Write to us at <Contact />.</p>
      </>),
    },
    {
      id: "children", title: "Children",
      body: <p>Margarakshak is not directed at children. A parent or guardian should create and manage the travel card for anyone under 18.</p>,
    },
    {
      id: "changes", title: "Changes to this policy",
      body: <p>If we change this policy in a way that affects you, we will update the date above and, for significant changes, tell you in the app.</p>,
    },
  ];
  return (
    <LegalShell
      title="Privacy policy"
      intro="Margarakshak asks for sensitive things: where you are, who you are and who to call. This policy says exactly what we collect, who sees it, how long we keep it and what you can do about it."
      summary={[
        ["What we collect", "Your travel card and your location while a trip is active."],
        ["Who sees it", "You, family you choose, and authorised administrators."],
        ["How long", `Deleted ${d} days after the trip ends.`],
      ]}
      sections={sections}
    />
  );
}

export function Terms() {
  const sections = [
    {
      id: "what", title: "What Margarakshak is",
      body: <p>Margarakshak is a trip-safety system made of an Android app and a web dashboard. The app shares a traveller&rsquo;s location and SOS signals. The dashboard lets authorised administrators, and family members the traveller chooses, follow a trip and respond to alerts.</p>,
    },
    {
      id: "emergency", title: "It does not replace emergency services",
      body: (<>
        <p>In an emergency in India, dial 112 first. Margarakshak can fail or be delayed. Phones lose signal, run out of battery, are closed by the operating system, or report a poor GPS position. We do not promise that an alert will be seen, that help will arrive, or how quickly. Treat the system as an extra layer, never the only one.</p>
      </>),
    },
    {
      id: "account", title: "Your account and your information",
      body: (<>
        <ul>
          <li>Give accurate information, and upload only an ID document that belongs to you.</li>
          <li>Share your Card ID only with people you want to be able to follow your trip.</li>
          <li>Keep your sign-in details to yourself.</li>
        </ul>
      </>),
    },
    {
      id: "use", title: "Acceptable use",
      body: (<>
        <p>Do not use Margarakshak to follow anyone without their knowledge and consent, to send false alerts, to probe or overload the service, or to access data that is not yours. We may suspend access that does.</p>
      </>),
    },
    {
      id: "admins", title: "Administrators",
      body: <p>Administrator access is for authorised tourism and police staff acting on a traveller&rsquo;s safety. Administrators must use traveller data only for that purpose. Their actions on alerts and incidents are recorded with the reason they give.</p>,
    },
    {
      id: "availability", title: "Availability and changes",
      body: <p>We may change, pause or end features, and the service may be unavailable from time to time, including when a provider we depend on is down.</p>,
    },
    {
      id: "liability", title: "Responsibility",
      body: <p>Margarakshak is provided as it is. To the extent the law allows, we are not liable for loss that results from a missed, delayed or mistaken alert, or from relying on the system instead of contacting emergency services.</p>,
    },
    {
      id: "law", title: "Governing law",
      body: <p>These terms are governed by the laws of India.</p>,
    },
    {
      id: "contact", title: "Contact",
      body: <p>Questions about these terms: <Contact />. How we handle your data is described in the <Link to="/privacy" className="lp-textlink">privacy policy</Link>.</p>,
    },
  ];
  return (
    <LegalShell
      title="Terms of use"
      intro="Plain terms for using the Margarakshak app and dashboard."
      sections={sections}
    />
  );
}
