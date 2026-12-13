import { defineAuth } from '@aws-amplify/backend';
import { postConfirmation } from './post-confirmation/resource';

export const ROLES = ['student', 'faculty', 'hod', 'organiser', 'warden', 'admin'] as const;

export const auth = defineAuth({
  loginWith: { email: true },
  userAttributes: {
    fullname: { required: true, mutable: true },
    // Role requested at sign-up. The post-confirmation trigger turns it into a Cognito group.
    'custom:role': { dataType: 'String', mutable: true },
  },
  groups: [...ROLES],
  triggers: { postConfirmation },
  access: (allow) => [allow.addUserToGroup(postConfirmation)],
});
