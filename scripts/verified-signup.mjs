/**
 * Sign-up for suites that test something other than verification.
 *
 * A new account can browse but not buy or sell until its email, WhatsApp
 * number and Aadhaar are verified. The suites that exercise trading sign
 * people up by the dozen; this wraps the route so each one comes out the far
 * side of those checks, the way a real person would after a few minutes.
 * smoke-verify.mjs is where the checks themselves are tested, end to end.
 */
const dist = new URL('../api/dist/', import.meta.url);
const { getRepository } = await import(new URL('api/src/data/index.js', dist));
const { toAuthUser } = await import(new URL('api/src/auth/mock-provider.js', dist));

export async function markVerified(userId, { address = true } = {}) {
  const repository = await getRepository();
  const user = await repository.getUserById(userId);
  const at = new Date().toISOString();
  user.verification = {
    ...user.verification,
    email: 'verified',
    phone: 'verified',
    governmentId: 'verified',
    proofs: {
      email: { address: user.email, at },
      phone: { number: user.phone, via: 'seed', at },
      aadhaar: { name: user.displayName, dob: '', gender: '', last4: '0000', mobile: user.phone, via: 'seed', at },
    },
  };
  // And somewhere to send what they buy: nothing is placed without an
  // address, as for a real buyer who filled one in at their first checkout.
  if (address && !user.shippingAddresses?.length) {
    user.shippingAddresses = [{
      id: `adr_${userId}`, label: 'Home', name: user.displayName, phone: user.phone || '+919876543210', altPhone: '',
      line1: '1 Test Street', line2: '', locality: 'Test Nagar', city: 'Bengaluru', state: 'Karnataka', pincode: '560001',
      isDefault: true, createdAt: at, updatedAt: at,
    }];
  }
  await repository.updateUser(user);
  return user;
}

/**
 * The signup route, with the account verified before the response is read.
 * `address: false` leaves the address book empty, for suites about it.
 */
export function verifiedSignup(signupRoute, options = {}) {
  return async (request, context) => {
    const response = await signupRoute(request, context);
    if (response.status === 201) {
      const user = await markVerified(response.jsonBody.user.id, options);
      response.jsonBody = { ...response.jsonBody, user: toAuthUser(user) };
    }
    return response;
  };
}
