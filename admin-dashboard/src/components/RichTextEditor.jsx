import { useMemo } from 'react';
import ReactDOM from 'react-dom';
import ReactQuill from 'react-quill';
import 'react-quill/dist/quill.snow.css';

// react-quill@2 still calls the legacy ReactDOM.findDOMNode, which React 19
// removed. Without this shim it hard-crashes on mount.
if (!ReactDOM.findDOMNode) {
  ReactDOM.findDOMNode = (node) => node;
}

const DEFAULT_TOOLBAR = [
  ['bold', 'italic', 'underline'],
  [{ list: 'ordered' }, { list: 'bullet' }],
  ['link', 'blockquote'],
  ['clean'],
];

const DEFAULT_FORMATS = [
  'bold', 'italic', 'underline',
  'list', 'bullet',
  'link', 'blockquote',
];

export function RichTextEditor({
  value,
  onChange,
  placeholder,
  toolbar = DEFAULT_TOOLBAR,
  formats = DEFAULT_FORMATS,
  minHeight = 160,
  className = '',
  // FormField clones its child and injects `form-input` into className.
  // `.form-input` has `height: var(--tap)` and horizontal padding, which
  // would crush a block editor to a ~40px pill. Strip it here so a
  // FormField-wrapped <RichTextEditor> keeps a full-sized box.
  ...rest
}) {
  const modules = useMemo(() => ({ toolbar }), [toolbar]);
  const heightPx = Number(minHeight) || 160;
  const cleanedClassName = className
    .split(/\s+/)
    .filter((c) => c && c !== 'form-input')
    .join(' ');

  return (
    <div
      {...rest}
      className={`rte-wrap ${cleanedClassName}`.trim()}
      style={{ '--rte-min-height': `${heightPx}px` }}
    >
      <ReactQuill
        theme="snow"
        value={value || ''}
        onChange={onChange}
        placeholder={placeholder}
        modules={modules}
        formats={formats}
      />
      <style dangerouslySetInnerHTML={{ __html: `
        /* Reads as the same input family as every Settings .form-input: same
           border token, same radius, same bg, same hover/focus treatment.
           Toolbar sits inside the same box, separated by one hairline.

           NOTE on .form-input: FormField clones its child and merges the
           .form-input class in. .form-input sets height: var(--tap) and
           horizontal padding, which would crush the editor to a 40px pill.
           We null those out explicitly so .rte-wrap keeps its own box
           regardless of whether it's wrapped by FormField. */
        .rte-wrap,
        .rte-wrap.form-input {
          height: auto;
          min-height: 0;
          padding: 0;
          border: 1px solid var(--border-default, rgba(255,255,255,0.15));
          border-radius: var(--r, 8px);
          background: var(--bg-elevated, #2e2318);
          overflow: visible;
          font-family: var(--f-body, inherit);
          transition: border-color 0.18s ease;
          display: flex;
          flex-direction: column;
          width: 100%;
          box-sizing: border-box;
        }
        .rte-wrap:hover { border-color: var(--border-strong, rgba(255,255,255,0.3)); }
        .rte-wrap:focus-within { border-color: var(--y-base, #D4AF37); }

        /* react-quill's bare wrapper — give it the same flex column so children
           can honour their own min-heights. */
        .rte-wrap .quill {
          display: flex;
          flex-direction: column;
          width: 100%;
          min-height: 0;
        }

        .rte-wrap .ql-toolbar.ql-snow {
          border: none;
          border-bottom: 1px solid var(--border-default, rgba(255,255,255,0.15));
          background: var(--bg-elevated, #2e2318);
          padding: 6px 10px;
          flex: 0 0 auto;
        }

        /* Force the container to its own box rather than height:100% which
           collapses to 0 when the parent has no explicit height. */
        .rte-wrap .ql-container.ql-snow {
          border: none;
          background: transparent;
          font-family: inherit;
          font-size: 0.86rem;
          height: auto;
          min-height: var(--rte-min-height, 160px);
          display: block;
          position: relative;
        }
        .rte-wrap .ql-editor {
          box-sizing: border-box;
          min-height: var(--rte-min-height, 160px);
          height: auto;
          color: var(--text-primary, #fdf8f1);
          font-family: inherit;
          font-weight: 300;
          line-height: 1.55;
          padding: 12px 14px;
          background: transparent;
        }
        .rte-wrap .ql-editor.ql-blank::before {
          color: var(--text-muted, rgba(253,248,241,0.5));
          font-style: normal;
          left: 14px;
          right: 14px;
          font-weight: 300;
        }
        .rte-wrap .ql-snow .ql-stroke { stroke: var(--text-muted, rgba(253,248,241,0.6)); }
        .rte-wrap .ql-snow .ql-fill { fill: var(--text-muted, rgba(253,248,241,0.6)); }
        .rte-wrap .ql-snow .ql-picker { color: var(--text-muted, rgba(253,248,241,0.6)); }
        .rte-wrap .ql-snow.ql-toolbar button { padding: 3px 5px; }
        .rte-wrap .ql-snow.ql-toolbar button:hover .ql-stroke,
        .rte-wrap .ql-snow.ql-toolbar button.ql-active .ql-stroke { stroke: var(--y-base, #D4AF37); }
        .rte-wrap .ql-snow.ql-toolbar button:hover .ql-fill,
        .rte-wrap .ql-snow.ql-toolbar button.ql-active .ql-fill { fill: var(--y-base, #D4AF37); }
        .rte-wrap .ql-editor blockquote {
          border-left: 3px solid var(--y-base, #D4AF37);
          padding-left: 12px;
          color: var(--text-muted, rgba(253,248,241,0.7));
          margin: 10px 0;
        }
        .rte-wrap .ql-editor a { color: var(--y-base, #D4AF37); }

        /* Mobile: toolbar wraps, buttons stay tap-friendly */
        @media (max-width: 640px) {
          .rte-wrap .ql-toolbar.ql-snow { padding: 6px 8px; }
          .rte-wrap .ql-snow.ql-toolbar button { width: 32px; height: 28px; }
          .rte-wrap .ql-editor { padding: 10px 12px; font-size: 0.9rem; }
        }
      `}} />
    </div>
  );
}
