import type { PostConfirmationTriggerHandler } from 'aws-lambda';
import {
  CognitoIdentityProviderClient,
  AdminAddUserToGroupCommand,
} from '@aws-sdk/client-cognito-identity-provider';

const client = new CognitoIdentityProviderClient();

// Demo mode: users pick their role at sign-up. "admin" can never be self-assigned.
const SELF_ASSIGNABLE = ['student', 'faculty', 'hod', 'organiser', 'warden'];

export const handler: PostConfirmationTriggerHandler = async (event) => {
  const requested = (event.request.userAttributes['custom:role'] || 'student').toLowerCase();
  const group = SELF_ASSIGNABLE.includes(requested) ? requested : 'student';
  await client.send(
    new AdminAddUserToGroupCommand({
      UserPoolId: event.userPoolId,
      Username: event.userName,
      GroupName: group,
    }),
  );
  return event;
};
