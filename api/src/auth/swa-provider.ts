import type { HttpRequest } from '@azure/functions';
import type {
  AuthMode,
  AuthUser,
  DemoAccount,
  LoginRequest,
  LoginResponse,
} from '../../../shared/contracts.js';
import type { Capability } from '../../../shared/enums.js';
import { hasAnyCapability } from '../../../shared/capabilities.js';
import { verifiedChecks } from '../../../shared/verification.js';
import type { Repository } from '../data/repository.js';
import { config } from '../config.js';
import { AuthError } from './errors.js';
import { toAuthUser } from './mock-provider.js';
import type { AuthService } from './types.js';
import { logError } from '../log.js';

/**
 * The real-auth swap-in target.
 *
 * Static Web Apps terminates the identity provider (Entra External ID, GitHub,
 * or a custom OIDC provider configured in staticwebapp.config.json) and injects
 * the resulting principal as the `x-ms-client-principal` header. This provider
 * reads that header and resolves it to the application's own user record.
 *
 * It is complete enough to switch on with `AUTH_MODE=swa` once a provider is
 * configured and users have been provisioned. Sign-in and sign-out are handled
 * by the platform at `/.auth/login/<provider>` and `/.auth/logout`, so the
 * credential endpoints intentionally refuse.
 */
export class StaticWebAppsAuthProvider implements AuthService {
  readonly mode: AuthMode = 'swa';

  constructor(
    private readonly repository: Repository,
    private readonly trust: typeof config.swaPrincipalTrust = config.swaPrincipalTrust,
  ) {}

  async getCurrentUser(request: HttpRequest): Promise<AuthUser | null> {
    // The header is only as good as the guarantee that Static Web Apps set it.
    // With none declared, nobody is signed in - see `swaPrincipalTrust`.
    if (!this.trust) return null;
    const principal = readClientPrincipal(request);
    if (!principal?.userId) return null;

    // The platform's user id is the link between the external identity and our
    // own user document; it is stored as the document id at provisioning time.
    const user = await this.repository.getUserById(principal.userId);
    if (!user || user.suspended) return null;

    // Admin is the one capability the identity provider can grant directly, so
    // it can be revoked there without a write to our store. The rest are
    // derived from verification state and are ours to decide.
    const authUser = toAuthUser(user);
    const platformAdmin = principal.userRoles?.includes('admin') ?? false;

    return platformAdmin
      ? { ...authUser, capabilities: { ...authUser.capabilities, isAdmin: true } }
      : authUser;
  }

  async requireAuth(request: HttpRequest): Promise<AuthUser> {
    if (!this.trust) {
      logError(
        'Sign-in is off: AUTH_MODE=swa trusts the x-ms-client-principal header, and this deployment has not said ' +
          'why it cannot be forged. Set SWA_PRINCIPAL_TRUST=managed or linked. See docs/AUTH.md.',
      );
      throw AuthError.signInUnavailable('Sign-in is temporarily unavailable. Please try again later.');
    }
    const user = await this.getCurrentUser(request);
    if (!user) throw AuthError.unauthenticated();
    return user;
  }

  async requireCapability(
    request: HttpRequest,
    capabilities: readonly Capability[],
  ): Promise<AuthUser> {
    const user = await this.requireAuth(request);
    if (!hasAnyCapability(user.capabilities, capabilities)) {
      const paused = AuthError.tradePaused(user, capabilities);
      if (paused) throw paused;
      if (capabilities.includes('buy') || capabilities.includes('sell')) throw AuthError.verificationRequired(capabilities, verifiedChecks(user));
      throw AuthError.forbidden(
        `This action requires one of: ${capabilities.join(', ')}.`,
      );
    }
    return user;
  }

  async login(_credentials: LoginRequest): Promise<LoginResponse> {
    throw AuthError.notImplemented(
      'Sign-in is handled by the identity provider. Redirect the browser to /.auth/login/<provider>.',
    );
  }

  async logout(_request: HttpRequest): Promise<void> {
    // The platform clears its own session at /.auth/logout; nothing to do here.
  }

  listDemoAccounts(): DemoAccount[] {
    return [];
  }

  loginCookies(): string[] {
    return [];
  }

  logoutCookies(): string[] {
    return [];
  }
}

interface ClientPrincipal {
  identityProvider?: string;
  userId?: string;
  userDetails?: string;
  userRoles?: string[];
}

function readClientPrincipal(request: HttpRequest): ClientPrincipal | null {
  const header = request.headers.get('x-ms-client-principal');
  if (!header) return null;
  try {
    return JSON.parse(Buffer.from(header, 'base64').toString('utf8')) as ClientPrincipal;
  } catch {
    return null;
  }
}
