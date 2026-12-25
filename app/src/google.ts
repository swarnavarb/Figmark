/**
 * Google's sign-in button. Its script is fetched only when the button is
 * about to be shown, so nobody else's visit touches Google.
 */
interface GoogleId {
  initialize: (options: { client_id: string; callback: (answer: { credential: string; state?: string }) => void; auto_select?: boolean; itp_support?: boolean }) => void;
  renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
}
const googleId = () => (window as unknown as { google?: { accounts?: { id?: GoogleId } } }).google?.accounts?.id;

let loading: Promise<GoogleId> | null = null;

function loadGoogle(): Promise<GoogleId> {
  loading ??= new Promise<GoogleId>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => {
      const id = googleId();
      if (id) resolve(id);
      else reject(new Error('Google sign-in did not start.'));
    };
    script.onerror = () => {
      script.remove();
      // A dropped connection is worth another try the next time the button is shown.
      loading = null;
      reject(new Error('Google sign-in did not load.'));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/**
 * Who asked, by the `state` Google hands back with the answer. Google keeps one
 * callback for the whole page, so with several buttons on it (Settings has
 * some) the answer has to be matched to the button that was pressed.
 */
const waiting = new Map<string, (credential: string) => void>();
let drawn = 0;
let startedFor: string | null = null;

/** Draws the button in `slot`; `onCredential` gets the ID token to send to our server. */
export async function drawGoogleButton(slot: HTMLElement, clientId: string, onCredential: (credential: string) => void): Promise<void> {
  const id = await loadGoogle();
  if (startedFor !== clientId) {
    id.initialize({ client_id: clientId, callback: ({ credential, state }) => waiting.get(state ?? '')?.(credential) });
    startedFor = clientId;
  }
  const state = `b${drawn += 1}`;
  waiting.set(state, onCredential);
  id.renderButton(slot, {
    type: 'standard', theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', logo_alignment: 'center', state,
    width: Math.round(Math.min(400, Math.max(200, slot.clientWidth || 320))),
  });
}
