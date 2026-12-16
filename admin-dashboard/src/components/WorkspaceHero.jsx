/** Centred page header shared by workspace pages. `icon` is a component reference, not an element. */
export function WorkspaceHero({ icon: Icon, eyebrow, title, sub, note }) {
  return (
    <header className="ws-hero">
      <div className="ws-hero__ornament" aria-hidden="true">
        <span className="ws-hero__line" />
        <span className="ws-hero__icon"><Icon size={18} /></span>
        <span className="ws-hero__line" />
      </div>
      <p className="ws-hero__eyebrow">{eyebrow}</p>
      <h1 className="ws-hero__title">{title}</h1>
      {(sub || note) && (
        <p className="ws-hero__sub">
          {sub}
          {sub && note && <br />}
          {note && <span className="ws-hero__sub--muted">{note}</span>}
        </p>
      )}
      <div className="ws-hero__divider" aria-hidden="true" />
    </header>
  );
}

export default WorkspaceHero;
