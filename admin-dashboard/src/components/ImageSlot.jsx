import { Upload, X, Image as ImageIcon, Loader2 } from 'lucide-react';

const VIDEO_RE = /\.(mp4|webm|mov)(\?.*)?$/i;
const isVideoUrl = (url) => VIDEO_RE.test(url || '');

/**
 * Reusable upload-and-preview slot. Hoisted from Content.jsx's media-tile
 * so Campaigns (dual desktop/mobile) and Collections (single) can share
 * the same centered, capped tile instead of each rolling their own.
 *
 * The tile shows exactly how the storefront will crop the uploaded media
 * (object-fit: cover at the given aspect ratio). Admins preview once here
 * — no "wait, how is this going to look live?" moment.
 *
 * Props
 * - label: accessible label for the Remove button (also surfaced in aria).
 * - imageUrl: current URL. Falsy renders an empty "NO MEDIA" placeholder.
 * - onUpload(file): called with the selected File. Caller handles upload
 *                   + any URL plumbing.
 * - onRemove: called when the admin clicks the × on a populated preview.
 * - uploading: when true, both buttons disable and the upload shows a
 *              spinner.
 * - aspectRatio: CSS aspect-ratio for the preview box. Default '4 / 3'.
 *                Pass '16 / 9' for landscape hero crops or '3 / 4' for
 *                portrait collection cards.
 * - maxWidth: CSS value for the tile's max width. Default '320px'.
 * - accept: file-input accept attribute. Defaults to the media types the
 *           storefront already supports.
 * - disabled: hides the Remove button and disables the upload input.
 */
export function ImageSlot({
  label = 'Media',
  imageUrl,
  onUpload,
  onRemove,
  uploading = false,
  aspectRatio = '4 / 3',
  maxWidth = '320px',
  accept = 'image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime',
  disabled = false,
}) {
  const current = imageUrl;
  return (
    <div
      className="image-slot"
      style={{ '--image-slot-max': maxWidth, '--image-slot-ratio': aspectRatio }}
    >
      <div className="image-slot__preview">
        {current ? (
          <>
            {isVideoUrl(current) ? (
              <video src={current} muted loop autoPlay playsInline />
            ) : (
              <img src={current} alt="" />
            )}
            {!disabled && (
              <button
                type="button"
                className="image-slot__remove"
                onClick={onRemove}
                aria-label={`Remove ${label}`}
              >
                <X size={14} />
              </button>
            )}
          </>
        ) : (
          <div className="image-slot__empty" aria-hidden="true">
            <ImageIcon size={28} />
            <span>No media</span>
          </div>
        )}
      </div>
      <label className={`image-slot__upload${uploading ? ' is-busy' : ''}${disabled ? ' is-disabled' : ''}`}>
        {uploading ? <Loader2 size={16} className="spin" /> : <Upload size={16} />}
        <span>
          {uploading ? 'Uploading…' : current ? 'Replace' : 'Upload image or video'}
        </span>
        <input
          type="file"
          accept={accept}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onUpload?.(file);
            // reset so uploading the same file twice re-fires onChange
            e.target.value = '';
          }}
          disabled={uploading || disabled}
        />
      </label>

      <style dangerouslySetInnerHTML={{ __html: `
        .image-slot,
        .image-slot.form-input {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: var(--sp-2, 8px);
          width: 100%;
          max-width: var(--image-slot-max, 320px);
          margin: 0 auto;
          height: auto;
          padding: 0;
          border: 0;
          background: transparent;
          border-radius: 0;
        }
        .image-slot__preview {
          position: relative;
          width: 100%;
          aspect-ratio: var(--image-slot-ratio, 4 / 3);
          border: 1px solid var(--border-default, rgba(253,248,241,.15));
          border-radius: var(--r, 8px);
          overflow: hidden;
          background: var(--bg-section, #1a140c);
        }
        .image-slot__preview img,
        .image-slot__preview video {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }
        .image-slot__empty {
          position: absolute;
          inset: 0;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 6px;
          color: var(--text-muted, #9a8f85);
          font-size: 0.74rem;
          text-transform: uppercase;
          letter-spacing: 0.1em;
          opacity: 0.55;
        }
        .image-slot__remove {
          position: absolute;
          top: 8px;
          right: 8px;
          width: 32px;
          height: 32px;
          border-radius: 50%;
          background: rgba(0,0,0,0.65);
          color: #fff;
          border: 1px solid rgba(255,255,255,0.4);
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: background 0.18s ease, transform 0.18s ease;
          z-index: 2;
          touch-action: manipulation;
        }
        .image-slot__remove:hover { background: #c0392b; transform: scale(1.06); }
        .image-slot__remove:focus-visible {
          outline: none;
          box-shadow: 0 0 0 3px var(--y-glow, rgba(212,175,55,.4));
        }
        .image-slot__upload {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: var(--sp-2, 8px);
          padding: 10px var(--sp-3, 12px);
          border: 1px dashed var(--border-default, rgba(253,248,241,.15));
          border-radius: var(--r, 8px);
          font-size: 0.82rem;
          color: var(--text-muted, #9a8f85);
          cursor: pointer;
          transition: border-color 0.18s ease, color 0.18s ease;
          min-height: 40px;
          box-sizing: border-box;
          background: transparent;
          text-align: center;
          width: 100%;
        }
        .image-slot__upload:hover { border-color: var(--y-base, #D4AF37); color: var(--y-base, #D4AF37); }
        .image-slot__upload.is-busy,
        .image-slot__upload.is-disabled { opacity: 0.6; cursor: not-allowed; pointer-events: none; }
        .image-slot__upload input[type="file"] { display: none; }
        .image-slot__upload:has(input:focus-visible) {
          outline: none;
          box-shadow: 0 0 0 3px var(--y-glow, rgba(212,175,55,.4));
        }

        @media (min-width: 640px) {
          .image-slot__remove { width: 28px; height: 28px; }
        }
      `}} />
    </div>
  );
}

export default ImageSlot;
