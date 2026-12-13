# AWS resources

Every AWS resource this project creates, in **ap-southeast-2**. All backend resources are defined in code (`amplify/`) and are created and deleted together by Amplify's deploy of each Git branch.

| Resource | Created by | Purpose | Ongoing cost | Status |
|---|---|---|---|---|
| Amplify Hosting app (GitHub-connected) | Console, "Create app" | Builds and hosts the PWA, deploys the backend | Free tier, then per build minute / GB served | Pending |
| Amplify service role | Console, during "Create app" | Lets Amplify deploy the backend stacks | Free | Pending |
| Cognito user pool + identity pool, groups (student, faculty, hod, organiser, warden, admin) | `amplify/auth` | Sign-in, roles | Free tier (50k MAU) | Pending |
| Lambda `post-confirmation` | `amplify/auth` | Adds new users to their group | Per request | Pending |
| Lambda `api`, Lambda `gate` | `amplify/functions` | API logic; gate verification | Per request | Pending |
| API Gateway HTTP API `pakka-pass-api` | `amplify/backend.ts` | REST endpoints, Cognito JWT auth | Per request | Pending |
| DynamoDB tables: Users, Sessions, Presence, Events (on-demand) | `amplify/backend.ts` | Data | Per request + storage | Pending |
| S3 bucket `pakkaPassFiles` (captures/ expire after 7 days) | `amplify/storage` | Face photos, gate captures | Per GB | Pending |
| KMS key, ECC_NIST_P256 SIGN_VERIFY | `amplify/backend.ts` | Signs pass certificates | **~US$1/month** + per signature | Pending |
| CloudWatch log groups (one per Lambda) | Automatic | Logs | Per GB | Pending |

Not created on purpose: no RDS/Aurora, NAT Gateway, OpenSearch, EKS, Redshift or SageMaker endpoints.

## Clean-up after the hackathon
Delete the Amplify app (Amplify console → App settings → Delete app). This removes the backend stacks above. The KMS key is scheduled for deletion with a 7-day waiting period.
