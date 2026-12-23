/**
 * Google's sign-in button. Its script is fetched only when the button is
 * about to be shown, so nobody else's visit touches Google.
 */
interface GoogleId {
  initialize: (options: { client_id: string; callback: (answer: { credential: string }) => void; auto_select?: boolean; itp_support?: boolean }) => void;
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

/** Draws the button in `slot`; `onCredential` gets the ID token to send to our server. */
export async function drawGoogleButton(slot: HTMLElement, clientId: string, onCredential: (credential: string) => void): Promise<void> {
  const id = await loadGoogle();
  id.initialize({ client_id: clientId, callback: ({ credential }) => onCredential(credential) });
  id.renderButton(slot, {
    type: 'standard', theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', logo_alignment: 'center',
    width: Math.round(Math.min(400, Math.max(200, slot.clientWidth || 320))),
  });
}
