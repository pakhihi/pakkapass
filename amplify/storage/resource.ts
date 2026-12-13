import { defineStorage } from '@aws-amplify/backend';
import { api } from '../functions/api/resource';
import { gate } from '../functions/gate/resource';

// faces/<userId>.jpg     registered face photo (uploaded via presigned URL from the api function)
// captures/<session>/... kiosk captures, deleted after 7 days by a lifecycle rule (backend.ts)
export const storage = defineStorage({
  name: 'pakkaPassFiles',
  access: (allow) => ({
    'faces/*': [allow.resource(api).to(['read', 'write']), allow.resource(gate).to(['read'])],
    'captures/*': [allow.resource(gate).to(['read', 'write']), allow.resource(api).to(['read'])],
  }),
});
