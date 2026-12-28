import { TestCheckSpec } from './types';

/**
 * Ready-made features with suggested checks (SRS FR-2.8). They are starting
 * points: both sides still read, edit and agree every check before locking,
 * and the developer's repository must contain the named test files.
 */
export interface FeatureTemplate {
  key: string;
  label: string;
  title: string;
  description: string;
  price: number;
  checks: Array<Omit<TestCheckSpec, 'id'>>;
}

export const FEATURE_TEMPLATES: FeatureTemplate[] = [
  {
    key: 'login',
    label: 'Login',
    title: 'User login',
    description:
      'Users sign in with email and password. Wrong passwords are refused with a clear message, and a signed-in user stays signed in until they log out.',
    price: 200,
    checks: [
      { name: 'Valid credentials sign in', description: 'A registered user with the right password reaches their account page.', command: 'npm test -- tests/login.valid.test.js' },
      { name: 'Wrong password is refused', description: 'A wrong password does not sign in and shows an error message.', command: 'npm test -- tests/login.invalid.test.js' },
      { name: 'Logout ends the session', description: 'After logging out, the account page asks to sign in again.', command: 'npm test -- tests/login.logout.test.js' },
    ],
  },
  {
    key: 'payment',
    label: 'Payment page',
    title: 'Checkout payment page',
    description:
      'Customers review their order total and pay with the agreed payment provider in test mode. A successful payment shows a confirmation; a declined card shows an error and nothing is charged.',
    price: 400,
    checks: [
      { name: 'Order total is correct', description: 'Total equals item prices times quantities, plus shipping, before paying.', command: 'npm test -- tests/payment.total.test.js' },
      { name: 'Successful test payment confirms the order', description: "The provider's test card succeeds and the order is marked paid.", command: 'npm test -- tests/payment.success.test.js' },
      { name: 'Declined card shows an error', description: "The provider's declined test card shows an error and the order stays unpaid.", command: 'npm test -- tests/payment.declined.test.js' },
    ],
  },
  {
    key: 'contact',
    label: 'Contact form',
    title: 'Contact form',
    description:
      'Visitors send a message with name, email and text. Missing or invalid fields are pointed out, and a sent message reaches the agreed inbox.',
    price: 150,
    checks: [
      { name: 'Required fields are checked', description: 'Empty name, invalid email or empty message are refused with a message next to the field.', command: 'npm test -- tests/contact.validation.test.js' },
      { name: 'Message is delivered', description: 'A valid message is passed to the mail service with the sender’s email as reply-to.', command: 'npm test -- tests/contact.send.test.js' },
    ],
  },
];
