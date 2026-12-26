import { h } from '../lib/dom';
import { expandUpcE, normalizeBarcode } from '../lib/openfoodfacts';
import { openSheet } from '../lib/ui';
import './barcode-scanner.css';

/** Chrome's built-in barcode reader (on Android it comes with Google Play services). Not in TypeScript's DOM types. */
interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue: string; format: string }>>;
}
interface BarcodeDetectorClass {
  new (options: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats(): Promise<string[]>;
}

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
const SCAN_INTERVAL_MS = 150;

/** Creates a detector for product barcodes, or null when this browser can't read them. */
async function createDetector(): Promise<BarcodeDetectorLike | null> {
  const Detector = (globalThis as { BarcodeDetector?: BarcodeDetectorClass }).BarcodeDetector;
  if (!Detector) return null;
  const supported = await Detector.getSupportedFormats();
  const formats = FORMATS.filter((f) => supported.includes(f));
  return formats.length ? new Detector({ formats }) : null;
}

function cameraError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError') return 'No camera access. Allow the camera for this site in the browser settings, or type the number below.';
  if (name === 'NotFoundError') return 'No camera found. Type the number below.';
  return 'The camera could not be started. Type the number below.';
}

/**
 * Opens a sheet that scans a product barcode with the camera, with a field to type it instead.
 * Resolves to the normalized barcode, or null when the sheet is closed.
 */
export function scanBarcode(): Promise<string | null> {
  return new Promise((resolve) => {
    let result: string | null = null;
    let closed = false;
    let stream: MediaStream | undefined;

    const video = h('video', { playsinline: true, 'aria-label': 'Camera picture' });
    video.muted = true;
    const view = h('div', { class: 'scanner-view' }, video);
    const status = h('p', { class: 'muted scanner-status', role: 'status' }, 'Starting the camera…');

    const input = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: 20, placeholder: 'e.g. 4006381333931', id: 'barcode-input' });
    const error = h('p', { class: 'food-error', role: 'alert', hidden: true }, 'That is not a valid barcode. Check the digits.');
    const submit = (e: Event) => {
      e.preventDefault();
      const code = normalizeBarcode(input.value);
      if (code) done(code);
      else error.hidden = false;
    };

    const done = (code: string) => {
      result = code;
      close();
    };
    const stopCamera = () => stream?.getTracks().forEach((t) => t.stop());
    const close = openSheet(
      h('div', { class: 'stack' },
        view,
        status,
        h('form', { class: 'stack', onsubmit: submit },
          h('div', {}, h('label', { for: 'barcode-input' }, 'Or type the number under the barcode'), input),
          error,
          h('button', { class: 'btn-secondary btn-block', type: 'submit' }, 'Look up'),
        ),
        h('p', { class: 'muted small' }, 'Only the barcode is sent to Open Food Facts (openfoodfacts.org). Its data is entered by volunteers, so check it against the label.'),
      ),
      {
        title: 'Scan barcode',
        onClose: () => {
          closed = true;
          stopCamera();
          resolve(result);
        },
      },
    );

    const fail = (message: string) => {
      stopCamera();
      view.hidden = true;
      status.textContent = message;
    };

    const run = async () => {
      const detector = await createDetector().catch(() => null);
      if (closed) return;
      if (!detector || !navigator.mediaDevices) return fail('This browser can\'t scan barcodes. Type the number below, or use Chrome on Android.');
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        // The sheet may have been closed while the permission prompt was open.
        if (closed) return stopCamera();
        video.srcObject = stream;
        await video.play();
      } catch (err) {
        if (!closed) fail(cameraError(err));
        return;
      }
      if (closed) return;
      status.textContent = 'Point the camera at the barcode.';

      let failures = 0;
      while (!closed) {
        try {
          for (const { rawValue, format } of await detector.detect(video)) {
            const code = normalizeBarcode(format === 'upc_e' ? expandUpcE(rawValue) : rawValue);
            if (code && !closed) return done(code);
          }
          failures = 0;
        } catch (err) {
          // A single frame can fail (e.g. while the app is in the background); give up only when it keeps failing.
          if (++failures >= 20 && !document.hidden) {
            console.error(err);
            if (!closed) fail('Scanning is not working on this device. Type the number below.');
            return;
          }
        }
        await new Promise((r) => setTimeout(r, SCAN_INTERVAL_MS));
      }
    };
    void run();
  });
}
