const actionFailures = {
  read: 'Try loading the register again.',
  sale: 'The sale couldn’t be saved. Try again.',
  expense: 'The expense couldn’t be saved. Try again.',
  stock: 'The inventory counts couldn’t be saved. Try again.',
  'cash-count': 'The cash count couldn’t be saved. Try again.',
  settings: 'The pricing settings couldn’t be saved. Try again.',
  signin: 'Sign-in didn’t finish. Try again.',
  signup: 'The staff login couldn’t be created. Try again or ask the shop owner for help.',
  session: 'The register couldn’t check your login. Try signing in again.',
  signout: 'Sign-out didn’t finish. Try again.',
};

const authErrors = new Map(Object.entries({
  invalid_credentials: 'The email or password is incorrect. Check both and try again.',
  user_banned: 'Sign-in is unavailable for this account. Ask the shop owner for help.',
  email_not_confirmed: 'Confirm your email before signing in. If the email never arrived, ask the shop owner to set up your login.',
  email_address_not_authorized: 'The confirmation email couldn’t be sent. Ask the shop owner to set up your staff login.',
  user_already_exists: 'That email already has a login. Try signing in.',
  email_exists: 'That email already has a login. Try signing in.',
  email_address_invalid: 'Enter a valid email address.',
  weak_password: 'Choose a stronger password with at least 12 characters.',
  signup_disabled: 'Ask the shop owner to create your staff login.',
  over_email_send_rate_limit: 'Too many confirmation requests. Wait a few minutes before trying again.',
  over_request_rate_limit: 'Too many attempts. Wait a few minutes and try again.',
}));

const sessionErrors = new Set([
  'PGRST301', 'PGRST303', 'bad_jwt', 'session_expired', 'session_not_found',
  'refresh_token_not_found', 'refresh_token_already_used',
]);

// The register RPCs share SQLSTATE 22023 for several deliberate validation messages.
// Match only messages authored for this UI so an unexpected database error stays private.
const validationErrors = new Map([
  ['Choose a valid business date.', 'Choose a valid date up to today.'],
  ['Choose day, week, or month.', 'Choose Day, Week, or Month to view the report.'],
  ['Choose a payment method.', 'Choose a payment method.'],
  ['Use up to 240 characters for the note.', 'Shorten the note to 240 characters or fewer.'],
  ['Add items to the sale.', 'Add at least one item to the sale.'],
  ['A sale can contain between 1 and 100 item lines.', 'A sale can have up to 100 item lines.'],
  ['Choose a valid service or add-on.', 'Choose a service or add-on from the list.'],
  ['Enter wash or dry cycles for each custom load.', 'Enter at least one wash or dry cycle for each custom load.'],
  ['Discount cannot exceed the subtotal.', 'Enter a discount equal to or below the subtotal.'],
  ['The amount received must match the sale total.', 'Enter an amount received that matches the sale total.'],
  ['Enter a valid payment reference.', 'Enter the reference from the payment receipt.'],
  ['Choose Paid or Unpaid.', 'Choose Paid or Unpaid.'],
  ['Enter a valid customer name.', 'Enter a customer name for an unpaid invoice. Names can have up to 120 characters.'],
  ['Remove the payment confirmation before saving as unpaid.', 'Clear the payment confirmation, then save as unpaid.'],
  ['Confirm the funds received before marking the invoice paid.', 'Confirm the funds received before marking the invoice paid.'],
  ['Payment date cannot be before the sale date.', 'Choose a payment date on or after the sale date.'],
  ['This sale has changed. Reopen it before saving.', 'Close the sale and reload the register to see the latest changes before editing it.'],
  ['Enter what the expense was for.', 'Describe what the expense was for.'],
  ['Enter the detergent and fabcon counts.', 'Enter the detergent and fabcon counts.'],
  ['Enter a whole number within the allowed range.', 'Check the quantities and amounts, then try again.'],
  ['Refresh the register before editing this discounted sale.', 'Refresh the register, then reopen the sale to edit it.'],
  ['Refresh the register before editing a sale with classified supply usage.', 'Refresh the register, then reopen the sale to edit it.'],
]);

export function registerError(error, action) {
  const { code, name, message, status } = error ?? {};
  if (globalThis.navigator?.onLine === false || name === 'AuthRetryableFetchError' ||
      (!code && /^(TypeError: )?(Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.?)(?:$|\s)/i.test(message ?? ''))) {
    return 'Check your internet connection, then try again.';
  }
  if (sessionErrors.has(code)) return 'Your session ended. Sign in again and retry.';
  if (authErrors.has(code)) return authErrors.get(code);
  if (status === 429) return 'Too many attempts. Wait a few minutes and try again.';
  if (code === '42501') {
    if (message === 'This account has no shop access.') return 'Ask the shop owner to approve this email for register access.';
    if (action === 'settings') return 'Only the shop owner can change pricing settings.';
    return 'This account doesn’t have permission for that action. Ask the shop owner for help.';
  }
  if (code === '22023' && validationErrors.has(message)) return validationErrors.get(message);
  if (code === '23505' && action === 'sale' && message === 'That payment reference is already linked to another sale.') {
    return 'That payment reference is already on another sale. Check the reference and try again.';
  }

  console.warn('LuckyMe register request failed', { action, code, status });
  return actionFailures[action];
}
