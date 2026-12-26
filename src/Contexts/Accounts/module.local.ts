import { randomBytes } from 'node:crypto';

import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { SignUpCommandEvent } from '@Contexts/Accounts/Application/Commands/SignUp/SignUpCommandEvent';
import { SignUpCommandHandler } from '@Contexts/Accounts/Application/Commands/SignUp/SignUpCommandHandler';
import { RecoverStalledApprovalsCommandEvent } from '@Contexts/Accounts/Application/Commands/RecoverStalledApprovals/RecoverStalledApprovalsCommandEvent';
import { RecoverStalledApprovalsCommandHandler } from '@Contexts/Accounts/Application/Commands/RecoverStalledApprovals/RecoverStalledApprovalsCommandHandler';
import { PostgresApprovalRuns } from '@Contexts/Accounts/Infrastructure/PostgresApprovalRuns';
import { CreateOrganisationCommandEvent } from '@Contexts/Accounts/Application/Commands/CreateOrganisation/CreateOrganisationCommandEvent';
import { CreateOrganisationCommandHandler } from '@Contexts/Accounts/Application/Commands/CreateOrganisation/CreateOrganisationCommandHandler';
import { AddMemberCommandEvent } from '@Contexts/Accounts/Application/Commands/AddMember/AddMemberCommandEvent';
import { AddMemberCommandHandler } from '@Contexts/Accounts/Application/Commands/AddMember/AddMemberCommandHandler';
import { RemoveMemberCommandEvent } from '@Contexts/Accounts/Application/Commands/RemoveMember/RemoveMemberCommandEvent';
import { RemoveMemberCommandHandler } from '@Contexts/Accounts/Application/Commands/RemoveMember/RemoveMemberCommandHandler';
import { GetMyAccountQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyAccount/GetMyAccountQueryHandler';
import { GetOrganisationQueryHandler } from '@Contexts/Accounts/Application/Queries/GetOrganisation/GetOrganisationQueryHandler';
import { GetMyOrganisationsQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyOrganisations/GetMyOrganisationsQueryHandler';
import { SignInCommandEvent } from '@Contexts/Accounts/Application/Commands/SignIn/SignInCommandEvent';
import { SignInCommandHandler } from '@Contexts/Accounts/Application/Commands/SignIn/SignInCommandHandler';
import { StartTwoFactorCommandEvent } from '@Contexts/Accounts/Application/Commands/StartTwoFactor/StartTwoFactorCommandEvent';
import { StartTwoFactorCommandHandler } from '@Contexts/Accounts/Application/Commands/StartTwoFactor/StartTwoFactorCommandHandler';
import { ConfirmTwoFactorCommandEvent } from '@Contexts/Accounts/Application/Commands/ConfirmTwoFactor/ConfirmTwoFactorCommandEvent';
import { ConfirmTwoFactorCommandHandler } from '@Contexts/Accounts/Application/Commands/ConfirmTwoFactor/ConfirmTwoFactorCommandHandler';
import { DisableTwoFactorCommandEvent } from '@Contexts/Accounts/Application/Commands/DisableTwoFactor/DisableTwoFactorCommandEvent';
import { DisableTwoFactorCommandHandler } from '@Contexts/Accounts/Application/Commands/DisableTwoFactor/DisableTwoFactorCommandHandler';
import { ITwoFactorCodes } from '@Contexts/Accounts/Application/Ports/ITwoFactorCodes';
import { ITwoFactorSecrets } from '@Contexts/Accounts/Application/Ports/ITwoFactorSecrets';
import { RandomTwoFactorSecrets } from '@Contexts/Accounts/Infrastructure/RandomTwoFactorSecrets';
import { Rfc6238TwoFactorCodes } from '@Contexts/Accounts/Infrastructure/Rfc6238TwoFactorCodes';
import { IOrganisationListings } from '@Contexts/Accounts/Application/Ports/IOrganisationListings';
import { ExportMyDataQueryHandler } from '@Contexts/Accounts/Application/Queries/ExportMyData/ExportMyDataQueryHandler';
import { ITravellerBookings } from '@Contexts/Accounts/Application/Ports/ITravellerBookings';
import { ITravellerFavourites } from '@Contexts/Accounts/Application/Ports/ITravellerFavourites';
import { ITravellerReceipts } from '@Contexts/Accounts/Application/Ports/ITravellerReceipts';
import { IStaysToCome } from '@Contexts/Accounts/Application/Ports/IStaysToCome';
import { CloseAccountCommandEvent } from '@Contexts/Accounts/Application/Commands/CloseAccount/CloseAccountCommandEvent';
import { CloseAccountCommandHandler } from '@Contexts/Accounts/Application/Commands/CloseAccount/CloseAccountCommandHandler';
import { EndSessionsCommandEvent } from '@Contexts/Accounts/Application/Commands/EndSessions/EndSessionsCommandEvent';
import { EndSessionsCommandHandler } from '@Contexts/Accounts/Application/Commands/EndSessions/EndSessionsCommandHandler';
import { AccountClosedHandler } from '@Contexts/Accounts/Application/Events/AccountClosedHandler';
import { AccountClosedEvent } from '@Contexts/Accounts/Domain/Account/AccountClosed';
import { SuspendAccountCommandEvent } from '@Contexts/Accounts/Application/Commands/SuspendAccount/SuspendAccountCommandEvent';
import { SuspendAccountCommandHandler } from '@Contexts/Accounts/Application/Commands/SuspendAccount/SuspendAccountCommandHandler';
import { ReinstateAccountCommandEvent } from '@Contexts/Accounts/Application/Commands/ReinstateAccount/ReinstateAccountCommandEvent';
import { ReinstateAccountCommandHandler } from '@Contexts/Accounts/Application/Commands/ReinstateAccount/ReinstateAccountCommandHandler';
import { GetAccountQueryHandler } from '@Contexts/Accounts/Application/Queries/GetAccount/GetAccountQueryHandler';
import { AccountSuspendedHandler } from '@Contexts/Accounts/Application/Events/AccountSuspendedHandler';
import { AccountReinstatedHandler } from '@Contexts/Accounts/Application/Events/AccountReinstatedHandler';
import { AccountSuspensionDecidedHandler } from '@Contexts/Accounts/Application/Events/AccountSuspensionDecidedHandler';
import { AccountReinstatementDecidedHandler } from '@Contexts/Accounts/Application/Events/AccountReinstatementDecidedHandler';
import { AccountSuspendedEvent, AccountReinstatedEvent } from '@Contexts/Accounts/Domain/Account/AccountSuspension';
import { AccountMarkedAsDemoEvent, AccountUnmarkedAsDemoEvent } from '@Contexts/Accounts/Domain/Account/AccountDemo';
import { MarkAccountAsDemoCommandEvent } from '@Contexts/Accounts/Application/Commands/MarkAccountAsDemo/MarkAccountAsDemoCommandEvent';
import { MarkAccountAsDemoCommandHandler } from '@Contexts/Accounts/Application/Commands/MarkAccountAsDemo/MarkAccountAsDemoCommandHandler';
import { MarkDemoAccountsCommandEvent } from '@Contexts/Accounts/Application/Commands/MarkDemoAccounts/MarkDemoAccountsCommandEvent';
import { MarkDemoAccountsCommandHandler } from '@Contexts/Accounts/Application/Commands/MarkDemoAccounts/MarkDemoAccountsCommandHandler';
import { WelcomeAccountsCommandEvent } from '@Contexts/Accounts/Application/Commands/WelcomeAccounts/WelcomeAccountsCommandEvent';
import { WelcomeAccountsCommandHandler } from '@Contexts/Accounts/Application/Commands/WelcomeAccounts/WelcomeAccountsCommandHandler';
import { UnmarkAccountAsDemoCommandEvent } from '@Contexts/Accounts/Application/Commands/UnmarkAccountAsDemo/UnmarkAccountAsDemoCommandEvent';
import { UnmarkAccountAsDemoCommandHandler } from '@Contexts/Accounts/Application/Commands/UnmarkAccountAsDemo/UnmarkAccountAsDemoCommandHandler';
import { AccountMarkedAsDemoHandler } from '@Contexts/Accounts/Application/Events/AccountMarkedAsDemoHandler';
import { AccountUnmarkedAsDemoHandler } from '@Contexts/Accounts/Application/Events/AccountUnmarkedAsDemoHandler';
import {
  AccountMarkedAsTesterEvent,
  AccountUnmarkedAsTesterEvent,
} from '@Contexts/Accounts/Domain/Account/AccountTester';
import { MarkAccountAsTesterCommandEvent } from '@Contexts/Accounts/Application/Commands/MarkAccountAsTester/MarkAccountAsTesterCommandEvent';
import { MarkAccountAsTesterCommandHandler } from '@Contexts/Accounts/Application/Commands/MarkAccountAsTester/MarkAccountAsTesterCommandHandler';
import { MarkTesterAccountsCommandEvent } from '@Contexts/Accounts/Application/Commands/MarkTesterAccounts/MarkTesterAccountsCommandEvent';
import { MarkTesterAccountsCommandHandler } from '@Contexts/Accounts/Application/Commands/MarkTesterAccounts/MarkTesterAccountsCommandHandler';
import { UnmarkAccountAsTesterCommandEvent } from '@Contexts/Accounts/Application/Commands/UnmarkAccountAsTester/UnmarkAccountAsTesterCommandEvent';
import { UnmarkAccountAsTesterCommandHandler } from '@Contexts/Accounts/Application/Commands/UnmarkAccountAsTester/UnmarkAccountAsTesterCommandHandler';
import { AccountMarkedAsTesterHandler } from '@Contexts/Accounts/Application/Events/AccountMarkedAsTesterHandler';
import { AccountUnmarkedAsTesterHandler } from '@Contexts/Accounts/Application/Events/AccountUnmarkedAsTesterHandler';
import { DescribePassportCommandEvent } from '@Contexts/Accounts/Application/Commands/DescribePassport/DescribePassportCommandEvent';
import { DescribePassportCommandHandler } from '@Contexts/Accounts/Application/Commands/DescribePassport/DescribePassportCommandHandler';
import { SetPassportVisibilityCommandEvent } from '@Contexts/Accounts/Application/Commands/SetPassportVisibility/SetPassportVisibilityCommandEvent';
import { SetPassportVisibilityCommandHandler } from '@Contexts/Accounts/Application/Commands/SetPassportVisibility/SetPassportVisibilityCommandHandler';
import { SetPassportPhotoCommandEvent } from '@Contexts/Accounts/Application/Commands/SetPassportPhoto/SetPassportPhotoCommandEvent';
import { SetPassportPhotoCommandHandler } from '@Contexts/Accounts/Application/Commands/SetPassportPhoto/SetPassportPhotoCommandHandler';
import { OpenPassportPhotoUploadLinkCommandEvent } from '@Contexts/Accounts/Application/Commands/OpenPassportPhotoUploadLink/OpenPassportPhotoUploadLinkCommandEvent';
import { OpenPassportPhotoUploadLinkCommandHandler } from '@Contexts/Accounts/Application/Commands/OpenPassportPhotoUploadLink/OpenPassportPhotoUploadLinkCommandHandler';
import { SetPassportPhotoByLinkCommandEvent } from '@Contexts/Accounts/Application/Commands/SetPassportPhotoByLink/SetPassportPhotoByLinkCommandEvent';
import { SetPassportPhotoByLinkCommandHandler } from '@Contexts/Accounts/Application/Commands/SetPassportPhotoByLink/SetPassportPhotoByLinkCommandHandler';
import { GetPassportPhotoUploadLinkQueryHandler } from '@Contexts/Accounts/Application/Queries/GetPassportPhotoUploadLink/GetPassportPhotoUploadLinkQueryHandler';
import { SetPassportPhotoFromUrlCommandEvent } from '@Contexts/Accounts/Application/Commands/SetPassportPhotoFromUrl/SetPassportPhotoFromUrlCommandEvent';
import { SetPassportPhotoFromUrlCommandHandler } from '@Contexts/Accounts/Application/Commands/SetPassportPhotoFromUrl/SetPassportPhotoFromUrlCommandHandler';
import { RemovePassportPhotoCommandEvent } from '@Contexts/Accounts/Application/Commands/RemovePassportPhoto/RemovePassportPhotoCommandEvent';
import { RemovePassportPhotoCommandHandler } from '@Contexts/Accounts/Application/Commands/RemovePassportPhoto/RemovePassportPhotoCommandHandler';
import { SetTravelPreferencesCommandEvent } from '@Contexts/Accounts/Application/Commands/SetTravelPreferences/SetTravelPreferencesCommandEvent';
import { SetTravelPreferencesCommandHandler } from '@Contexts/Accounts/Application/Commands/SetTravelPreferences/SetTravelPreferencesCommandHandler';
import { ReportPassportPhotoCommandEvent } from '@Contexts/Accounts/Application/Commands/ReportPassportPhoto/ReportPassportPhotoCommandEvent';
import { ReportPassportPhotoCommandHandler } from '@Contexts/Accounts/Application/Commands/ReportPassportPhoto/ReportPassportPhotoCommandHandler';
import { GetMyPassportQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyPassport/GetMyPassportQueryHandler';
import { GetTravellerPassportQueryHandler } from '@Contexts/Accounts/Application/Queries/GetTravellerPassport/GetTravellerPassportQueryHandler';
import { GetPassportPhotoQueryHandler } from '@Contexts/Accounts/Application/Queries/GetPassportPhoto/GetPassportPhotoQueryHandler';
import { PassportPhotoReportedHandler } from '@Contexts/Accounts/Application/Events/PassportPhotoReportedHandler';
import { ErasePassportOnAccountClosedHandler } from '@Contexts/Accounts/Application/Events/ErasePassportOnAccountClosedHandler';
import { PassportReportUpheldIntegrationEventHandler } from '@Contexts/Accounts/Application/Events/PassportReportUpheldIntegrationEventHandler';
import { PassportReaders } from '@Contexts/Accounts/Application/Passports';
import { IListingPlaces } from '@Contexts/Accounts/Application/Ports/IListingPlaces';
import { IStayAppreciations } from '@Contexts/Accounts/Application/Ports/IStayAppreciations';
import { IListingSettingNames } from '@Contexts/Accounts/Application/Ports/IListingSettingNames';
import { IPassportPhotoNormaliser } from '@Contexts/Accounts/Application/Ports/IPassportPhotoNormaliser';
import { IPassportPhotoSource } from '@Contexts/Accounts/Application/Ports/IPassportPhotoSource';
import { IPassportPhotoUploadSecrets } from '@Contexts/Accounts/Application/Ports/IPassportPhotoUploadSecrets';
import { ITravellerStays } from '@Contexts/Accounts/Application/Ports/ITravellerStays';
import { PassportPhotoReportedEvent } from '@Contexts/Accounts/Domain/Passport/PassportEvents';
import { PostgresPassports } from '@Contexts/Accounts/Infrastructure/PostgresPassports';
import { PostgresPassportQueries } from '@Contexts/Accounts/Infrastructure/PostgresPassportQueries';
import { PostgresPassportPhotoFiles } from '@Contexts/Accounts/Infrastructure/PostgresPassportPhotoFiles';
import { SharpPassportPhotoNormaliser } from '@Contexts/Accounts/Infrastructure/SharpPassportPhotoNormaliser';
import { RandomPassportPhotoUploadSecrets } from '@Contexts/Accounts/Infrastructure/RandomPassportPhotoUploadSecrets';
import { ReportUpheldIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';
import { PostgresAccountQueries } from '@Contexts/Accounts/Infrastructure/PostgresAccountQueries';
import { PostgresAccounts } from '@Contexts/Accounts/Infrastructure/PostgresAccounts';
import { PostgresOrganisationQueries } from '@Contexts/Accounts/Infrastructure/PostgresOrganisationQueries';
import { PostgresOrganisations } from '@Contexts/Accounts/Infrastructure/PostgresOrganisations';
import { ScryptPasswordHasher } from '@Contexts/Accounts/Infrastructure/ScryptPasswordHasher';
import { HmacTokens, tokenKeyOf } from '@Contexts/Accounts/Infrastructure/HmacTokens';
import { bearerAuthenticator } from '@Contexts/Accounts/Presentation/API/REST/authenticate';
import { Administrators } from '@Contexts/Accounts/Domain/Account/Administrators';
import { Clock } from '@SharedKernel/Application/Clock';
import { RequestEmailVerificationCommandEvent } from '@Contexts/Accounts/Application/Commands/RequestEmailVerification/RequestEmailVerificationCommandEvent';
import { RequestEmailVerificationCommandHandler } from '@Contexts/Accounts/Application/Commands/RequestEmailVerification/RequestEmailVerificationCommandHandler';
import { VerifyEmailCommandEvent } from '@Contexts/Accounts/Application/Commands/VerifyEmail/VerifyEmailCommandEvent';
import { VerifyEmailCommandHandler } from '@Contexts/Accounts/Application/Commands/VerifyEmail/VerifyEmailCommandHandler';
import { ChangeEmailCommandEvent } from '@Contexts/Accounts/Application/Commands/ChangeEmail/ChangeEmailCommandEvent';
import { ChangeEmailCommandHandler } from '@Contexts/Accounts/Application/Commands/ChangeEmail/ChangeEmailCommandHandler';
import { SetLanguageCommandEvent } from '@Contexts/Accounts/Application/Commands/SetLanguage/SetLanguageCommandEvent';
import { SetLanguageCommandHandler } from '@Contexts/Accounts/Application/Commands/SetLanguage/SetLanguageCommandHandler';
import { EmailVerificationRequestedHandler } from '@Contexts/Accounts/Application/Events/EmailVerificationRequestedHandler';
import { PasswordResetRequestedHandler } from '@Contexts/Accounts/Application/Events/PasswordResetRequestedHandler';
import { AccountInvitedHandler } from '@Contexts/Accounts/Application/Events/AccountInvitedHandler';
import { CompanionInvitedIntegrationEventHandler } from '@Contexts/Accounts/Application/Events/CompanionInvitedIntegrationEventHandler';
import { ReplaceTemporaryPasswordCommandEvent } from '@Contexts/Accounts/Application/Commands/ReplaceTemporaryPassword/ReplaceTemporaryPasswordCommandEvent';
import { ReplaceTemporaryPasswordCommandHandler } from '@Contexts/Accounts/Application/Commands/ReplaceTemporaryPassword/ReplaceTemporaryPasswordCommandHandler';
import { ITemporaryPasswords } from '@Contexts/Accounts/Application/Ports/ITemporaryPasswords';
import { RandomTemporaryPasswords } from '@Contexts/Accounts/Infrastructure/RandomTemporaryPasswords';
import { AccountInvitedEvent } from '@Contexts/Accounts/Domain/Account/TemporaryPassword';
import { CompanionInvitedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/TripIntegrationEvents';
import { PasswordResetHandler } from '@Contexts/Accounts/Application/Events/PasswordResetHandler';
import { EmailChangedHandler } from '@Contexts/Accounts/Application/Events/EmailChangedHandler';
import { AccountWelcomedHandler } from '@Contexts/Accounts/Application/Events/AccountWelcomedHandler';
import { AccountWelcomedEvent } from '@Contexts/Accounts/Domain/Account/AccountWelcome';
import { PasswordResetEvent, PasswordResetRequestedEvent } from '@Contexts/Accounts/Domain/Account/PasswordReset';
import { RequestPasswordResetCommandEvent } from '@Contexts/Accounts/Application/Commands/RequestPasswordReset/RequestPasswordResetCommandEvent';
import { RequestPasswordResetCommandHandler } from '@Contexts/Accounts/Application/Commands/RequestPasswordReset/RequestPasswordResetCommandHandler';
import { ResetPasswordCommandEvent } from '@Contexts/Accounts/Application/Commands/ResetPassword/ResetPasswordCommandEvent';
import { ResetPasswordCommandHandler } from '@Contexts/Accounts/Application/Commands/ResetPassword/ResetPasswordCommandHandler';
import { IPasswordResetTokens } from '@Contexts/Accounts/Application/Ports/IPasswordResetTokens';
import { RandomPasswordResetTokens } from '@Contexts/Accounts/Infrastructure/RandomPasswordResetTokens';
import {
  EmailChangedEvent,
  EmailVerificationRequestedEvent,
} from '@Contexts/Accounts/Domain/Account/EmailVerification';
import { IEmailVerificationCodes } from '@Contexts/Accounts/Application/Ports/IEmailVerificationCodes';
import { DeclareTraderInformationCommandEvent } from '@Contexts/Accounts/Application/Commands/DeclareTraderInformation/DeclareTraderInformationCommandEvent';
import { DeclareTraderInformationCommandHandler } from '@Contexts/Accounts/Application/Commands/DeclareTraderInformation/DeclareTraderInformationCommandHandler';
import { ClearTraderInformationCommandEvent } from '@Contexts/Accounts/Application/Commands/ClearTraderInformation/ClearTraderInformationCommandEvent';
import { ClearTraderInformationCommandHandler } from '@Contexts/Accounts/Application/Commands/ClearTraderInformation/ClearTraderInformationCommandHandler';
import { GetTraderInformationQueryHandler } from '@Contexts/Accounts/Application/Queries/GetTraderInformation/GetTraderInformationQueryHandler';
import { PublishTermsCommandEvent } from '@Contexts/Accounts/Application/Commands/PublishTerms/PublishTermsCommandEvent';
import { PublishTermsCommandHandler } from '@Contexts/Accounts/Application/Commands/PublishTerms/PublishTermsCommandHandler';
import { AcceptTermsCommandEvent } from '@Contexts/Accounts/Application/Commands/AcceptTerms/AcceptTermsCommandEvent';
import { AcceptTermsCommandHandler } from '@Contexts/Accounts/Application/Commands/AcceptTerms/AcceptTermsCommandHandler';
import { TermsPublishedHandler } from '@Contexts/Accounts/Application/Events/TermsPublishedHandler';
import { TermsAnnouncedEvent, TermsPublishedEvent } from '@Contexts/Accounts/Domain/Terms/TermsVersion';
import { TermsAnnouncedHandler } from '@Contexts/Accounts/Application/Events/TermsAnnouncedHandler';
import { GetCurrentTermsQueryHandler } from '@Contexts/Accounts/Application/Queries/GetCurrentTerms/GetCurrentTermsQueryHandler';
import { GetTermsQueryHandler } from '@Contexts/Accounts/Application/Queries/GetTerms/GetTermsQueryHandler';
import { PostgresTerms, PostgresTermsQueries } from '@Contexts/Accounts/Infrastructure/PostgresTerms';
import { LinkSubjectCommandEvent } from '@Contexts/Accounts/Application/Commands/LinkSubject/LinkSubjectCommandEvent';
import { LinkSubjectCommandHandler } from '@Contexts/Accounts/Application/Commands/LinkSubject/LinkSubjectCommandHandler';
import { UnlinkSubjectCommandEvent } from '@Contexts/Accounts/Application/Commands/UnlinkSubject/UnlinkSubjectCommandEvent';
import { UnlinkSubjectCommandHandler } from '@Contexts/Accounts/Application/Commands/UnlinkSubject/UnlinkSubjectCommandHandler';
import { GetMyLinksQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyLinks/GetMyLinksQueryHandler';
import { IDelegatedTokens } from '@Contexts/Accounts/Application/Ports/IDelegatedTokens';
import { NoDelegatedTokens } from '@Contexts/Accounts/Infrastructure/NoDelegatedTokens';
import { PostgresAccountLinks } from '@Contexts/Accounts/Infrastructure/PostgresAccountLinks';
import { PostgresAccountLinkQueries } from '@Contexts/Accounts/Infrastructure/PostgresAccountLinkQueries';
import { UseAgentAccessCommandEvent } from '@Contexts/Accounts/Application/Commands/UseAgentAccess/UseAgentAccessCommandEvent';
import { UseAgentAccessCommandHandler } from '@Contexts/Accounts/Application/Commands/UseAgentAccess/UseAgentAccessCommandHandler';
import { ConsentAgentAccessCommandEvent } from '@Contexts/Accounts/Application/Commands/ConsentAgentAccess/ConsentAgentAccessCommandEvent';
import { ConsentAgentAccessCommandHandler } from '@Contexts/Accounts/Application/Commands/ConsentAgentAccess/ConsentAgentAccessCommandHandler';
import { RevokeAgentAccessCommandEvent } from '@Contexts/Accounts/Application/Commands/RevokeAgentAccess/RevokeAgentAccessCommandEvent';
import { RevokeAgentAccessCommandHandler } from '@Contexts/Accounts/Application/Commands/RevokeAgentAccess/RevokeAgentAccessCommandHandler';
import { GetMyAgentsQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyAgents/GetMyAgentsQueryHandler';
import { AgentAccessRevokedHandler } from '@Contexts/Accounts/Application/Events/AgentAccessRevokedHandler';
import { AgentAccessRevokedEvent } from '@Contexts/Accounts/Domain/AgentAccess/AgentAccessEvents';
import { IProviderGrants } from '@Contexts/Accounts/Application/Ports/IProviderGrants';
import { NoProviderGrants } from '@Contexts/Accounts/Infrastructure/NoProviderGrants';
import { PostgresAgentAccesses } from '@Contexts/Accounts/Infrastructure/PostgresAgentAccesses';
import { PostgresAgentAccessQueries } from '@Contexts/Accounts/Infrastructure/PostgresAgentAccessQueries';
import { RequestApprovalCommandEvent } from '@Contexts/Accounts/Application/Commands/RequestApproval/RequestApprovalCommandEvent';
import {
  ApprovalPage,
  RequestApprovalCommandHandler,
} from '@Contexts/Accounts/Application/Commands/RequestApproval/RequestApprovalCommandHandler';
import { GrantApprovalCommandEvent } from '@Contexts/Accounts/Application/Commands/GrantApproval/GrantApprovalCommandEvent';
import { GrantApprovalCommandHandler } from '@Contexts/Accounts/Application/Commands/GrantApproval/GrantApprovalCommandHandler';
import { GetMyApprovalsQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyApprovals/GetMyApprovalsQueryHandler';
import { GetApprovalQueryHandler } from '@Contexts/Accounts/Application/Queries/GetApproval/GetApprovalQueryHandler';
import { RefuseApprovalCommandEvent } from '@Contexts/Accounts/Application/Commands/RefuseApproval/RefuseApprovalCommandEvent';
import { RefuseApprovalCommandHandler } from '@Contexts/Accounts/Application/Commands/RefuseApproval/RefuseApprovalCommandHandler';
import { RetryApprovalCommandEvent } from '@Contexts/Accounts/Application/Commands/RetryApproval/RetryApprovalCommandEvent';
import { RetryApprovalCommandHandler } from '@Contexts/Accounts/Application/Commands/RetryApproval/RetryApprovalCommandHandler';
import { ApprovalGrantedHandler } from '@Contexts/Accounts/Application/Events/ApprovalGrantedHandler';
import { RunApprovedActingHandler } from '@Contexts/Accounts/Application/Events/RunApprovedActingHandler';
import { ApprovalRetriedHandler } from '@Contexts/Accounts/Application/Events/ApprovalRetriedHandler';
import { ApprovalGrantedEvent, ApprovalRetriedEvent } from '@Contexts/Accounts/Domain/Approval/ApprovalEvents';
import { PostgresApprovals } from '@Contexts/Accounts/Infrastructure/PostgresApprovals';
import { PostgresApprovalUses } from '@Contexts/Accounts/Infrastructure/PostgresApprovalUses';
import { PostgresApprovalQueries } from '@Contexts/Accounts/Infrastructure/PostgresApprovalQueries';
import { StartActingAsCommandEvent } from '@Contexts/Accounts/Application/Commands/StartActingAs/StartActingAsCommandEvent';
import { StartActingAsCommandHandler } from '@Contexts/Accounts/Application/Commands/StartActingAs/StartActingAsCommandHandler';
import { EndActingAsCommandEvent } from '@Contexts/Accounts/Application/Commands/EndActingAs/EndActingAsCommandEvent';
import { EndActingAsCommandHandler } from '@Contexts/Accounts/Application/Commands/EndActingAs/EndActingAsCommandHandler';
import { GetActingSessionQueryHandler } from '@Contexts/Accounts/Application/Queries/GetActingSession/GetActingSessionQueryHandler';
import { FindAccountByEmailQueryHandler } from '@Contexts/Accounts/Application/Queries/FindAccountByEmail/FindAccountByEmailQueryHandler';
import { ActingStartedHandler } from '@Contexts/Accounts/Application/Events/ActingStartedHandler';
import { ActingEndedHandler } from '@Contexts/Accounts/Application/Events/ActingEndedHandler';
import { ActingEndedEvent, ActingStartedEvent } from '@Contexts/Accounts/Domain/ActingSession/ActingSessionEvents';
import { PostgresActingSessions } from '@Contexts/Accounts/Infrastructure/PostgresActingSessions';
import { PostgresActingSessionQueries } from '@Contexts/Accounts/Infrastructure/PostgresActingSessionQueries';

/**
 * The Accounts context, wired to the database the application keeps its state in. The signing key
 * is made on the first start and kept there, so the tokens issued before a restart still hold.
 * `authenticate` is what the transport calls to say who is signed in. `organisationListings` answers which
 * listings an organisation holds: the composition root gives the adapter over Listings' read model (ADR 26).
 * `travellerBookings`, `travellerFavourites` and `travellerReceipts` answer what Booking, Listings and Payments hold about a traveller, for
 * their export (ADR 51). `administratorEmails` is ADMIN_EMAILS, the comma-separated emails of the administrators; Accounts decides who they are (ADR 41).
 * `clock` is what time it is, and `emailCodeTtlSeconds` how long a code to verify an email stays valid (EMAIL_CODE_TTL_SECONDS, 900 when not
 * set): a code is kept until then, and is refused after it (request 76). `emailCodes` proposes the codes, six digits from the randomness
 * the composition root gives; a test gives one that proposes a known code.
 * `machineClock` is the machine's own time, which the two-factor codes follow and Akoste's clock does not (request 77, ADR 79).
 * `twoFactorSecrets` proposes the secrets and recovery codes, and `twoFactorCodes` the codes of a step; both are the real ones unless
 * a test gives its own (ADR 79).
 * `delegatedTokens` verifies the tokens the authorization server issues for Akoste's resource (ADR 103): the composition root
 * gives the adapter over the provider's keys when AUTH0_DOMAIN and MCP_RESOURCE are set, and none otherwise, so that no such token
 * proves anything and linking refuses every subject; a test gives one that knows its tokens.
 * `providerGrants` asks the authorization server to forget a person's grant to a client they revoked (ADR 104, best effort): the
 * composition root gives the adapter over Auth0's Management API when its application's credentials are set, and none otherwise.
 * `approvalPage` is where the person grants an approval (ADR 100): the front end's page for it, given the approval's id, which the
 * composition root knows from APPROVAL_PAGE_URL; the answer to a request carries it. A grant, and a retry, are announced as the
 * integration event ApprovalGranted, which the context that owns the operation runs it on (ADR 119).
 * An administrator acts as an account for an hour (ADR 125): `authenticate` checks a session's token against the sessions at each
 * request, at `clock`; the MCP transport asks GetActingSession, as the administrator, at each call.
 * `passwordResetTokens` proposes the tokens a password reset link carries, 32 random bytes (ADR 128); a link works for
 * PASSWORD_RESET_TTL_SECONDS, half an hour.
 * `passport` holds what the traveller's passport asks other contexts (ADR 145), each through a port Accounts owns: the traveller's
 * bookings (Booking), where listings are and the names of their settings (Listings); its photos are normalised by `normaliser`, and
 * fetched from an address by `photos` when an assistant sends one (none: such a photo is refused as unreachable); an upload link
 * opens the page `uploadPage` names for its secret (the site's `/passport-photo/#…` when not given), with a secret `uploadSecrets`
 * draws.
 */
/** What a passport asks of Booking and Listings, and how its photos are normalised (ADR 145). */
export interface PassportSources {
  stays: ITravellerStays;
  places: IListingPlaces;
  appreciations: IStayAppreciations;
  settingNames: IListingSettingNames;
  normaliser?: IPassportPhotoNormaliser;
  photos?: IPassportPhotoSource;
  uploadPage?: (secret: string) => string;
  uploadSecrets?: IPassportPhotoUploadSecrets;
}

/** No way to fetch a photo from an address: each is refused, by name, and the rest runs. */
const NO_PHOTO_SOURCE: IPassportPhotoSource = {
  fetch: async () => ({ refused: 'unreachable', reason: 'no photo is fetched from an address here' }),
};

/** How long a password reset link works: half an hour (ADR 128). */
export const PASSWORD_RESET_TTL_SECONDS = 1800;

export function accountsWiring(
  database: PostgresDatabase,
  organisationListings: IOrganisationListings,
  travellerBookings: ITravellerBookings,
  travellerFavourites: ITravellerFavourites,
  travellerReceipts: ITravellerReceipts,
  staysToCome: IStaysToCome,
  passport: PassportSources,
  administratorEmails: string,
  clock: Clock,
  emailCodeTtlSeconds: number,
  emailCodes: IEmailVerificationCodes,
  machineClock: () => Date,
  twoFactorSecrets: ITwoFactorSecrets = new RandomTwoFactorSecrets(),
  twoFactorCodes: ITwoFactorCodes = new Rfc6238TwoFactorCodes(),
  delegatedTokens: IDelegatedTokens = new NoDelegatedTokens(),
  providerGrants: IProviderGrants = new NoProviderGrants(),
  approvalPage: ApprovalPage = id => `/approvals/${id}`,
  passwordResetTokens: IPasswordResetTokens = new RandomPasswordResetTokens(),
  tokenKey?: string,
  temporaryPasswords: ITemporaryPasswords = new RandomTemporaryPasswords(),
) {
  const accounts = new PostgresAccounts(database);
  const administrators = new Administrators(administratorEmails);
  const accountQueries = new PostgresAccountQueries(database, administrators);
  const organisations = new PostgresOrganisations(database);
  const organisationQueries = new PostgresOrganisationQueries(database);
  const hasher = new ScryptPasswordHasher();
  const terms = new PostgresTerms(database);
  const termsQueries = new PostgresTermsQueries(database);
  // The tokens' key is ACCOUNT_TOKEN_KEY when it is set, kept out of the database (ADR 155); else the one the database keeps.
  // A key that is not one stops the application as it starts, never at a sign-in.
  const givenKey = tokenKey === undefined ? undefined : tokenKeyOf(tokenKey);
  const tokens = new HmacTokens(
    givenKey === undefined
      ? () => database.setting('accounts.token-key', () => randomBytes(32).toString('hex'))
      : async () => givenKey,
    // A token's thirty days are the machine's, as a two-factor code's step is (ADR 79): CLOCK_OFFSET_DAYS moves the business's now,
    // and does not sign anyone out (ADR 155).
    machineClock,
  );
  const links = new PostgresAccountLinks(database);
  const linkQueries = new PostgresAccountLinkQueries(database);
  const agentAccesses = new PostgresAgentAccesses(database);
  const agentAccessQueries = new PostgresAgentAccessQueries(database);
  const approvals = new PostgresApprovals(database);
  // The uses of an approval, for Accounts' own operation that runs on one (ADR 158), as the other contexts' adapters use them.
  const approvalUses = new PostgresApprovalUses(database);
  const approvalQueries = new PostgresApprovalQueries(database);
  // Whether an approval's operation ran, as its command recorded it under its run key (ADR 203), for the sweep that recovers one.
  const approvalRuns = new PostgresApprovalRuns(database);
  const actingSessions = new PostgresActingSessions(database);
  const actingSessionQueries = new PostgresActingSessionQueries(database);
  const passports = new PostgresPassports(database);
  const passportQueries = new PostgresPassportQueries(database);
  const passportPhotos = new PostgresPassportPhotoFiles(database);
  const passportReaders = new PassportReaders(
    passport.stays,
    accountQueries,
    organisationQueries,
    organisationListings,
  );

  const module = new Module({
    name: 'Accounts',
    commands: [
      { event: SignUpCommandEvent, handlers: [new SignUpCommandHandler(accounts, hasher, administrators)] },
      {
        event: RecoverStalledApprovalsCommandEvent,
        handlers: [new RecoverStalledApprovalsCommandHandler(approvals, approvalRuns, clock)],
      },
      {
        event: SignInCommandEvent,
        handlers: [new SignInCommandHandler(accounts, hasher, twoFactorCodes, clock, machineClock)],
      },
      {
        event: StartTwoFactorCommandEvent,
        handlers: [new StartTwoFactorCommandHandler(accounts, twoFactorSecrets, clock)],
      },
      {
        event: ConfirmTwoFactorCommandEvent,
        handlers: [new ConfirmTwoFactorCommandHandler(accounts, twoFactorCodes, twoFactorSecrets, clock, machineClock)],
      },
      {
        event: DisableTwoFactorCommandEvent,
        handlers: [new DisableTwoFactorCommandHandler(accounts, hasher, twoFactorCodes, clock, machineClock)],
      },
      {
        event: CreateOrganisationCommandEvent,
        handlers: [new CreateOrganisationCommandHandler(organisations, accountQueries)],
      },
      { event: AddMemberCommandEvent, handlers: [new AddMemberCommandHandler(organisations, accountQueries)] },
      { event: RemoveMemberCommandEvent, handlers: [new RemoveMemberCommandHandler(organisations)] },
      {
        event: CloseAccountCommandEvent,
        handlers: [new CloseAccountCommandHandler(accounts, staysToCome, clock)],
      },
      { event: EndSessionsCommandEvent, handlers: [new EndSessionsCommandHandler(accounts, clock)] },
      {
        event: SuspendAccountCommandEvent,
        handlers: [new SuspendAccountCommandHandler(accounts, accountQueries, clock)],
      },
      {
        event: ReinstateAccountCommandEvent,
        handlers: [new ReinstateAccountCommandHandler(accounts, accountQueries, clock)],
      },
      {
        event: MarkAccountAsDemoCommandEvent,
        handlers: [new MarkAccountAsDemoCommandHandler(accounts, accountQueries, clock)],
      },
      // The demo accounts the configuration names (DEMO_EMAILS) are marked at startup by the composition root.
      { event: MarkDemoAccountsCommandEvent, handlers: [new MarkDemoAccountsCommandHandler(accounts, clock)] },
      // The accounts made before the welcome stamp are stamped at startup by the composition root (ADR 145).
      { event: WelcomeAccountsCommandEvent, handlers: [new WelcomeAccountsCommandHandler(accounts, clock)] },
      {
        event: UnmarkAccountAsDemoCommandEvent,
        handlers: [new UnmarkAccountAsDemoCommandHandler(accounts, accountQueries, clock)],
      },
      // Test accounts (ADR 212): marked by an administrator, or at startup from TESTER_EMAILS by the composition root.
      {
        event: MarkAccountAsTesterCommandEvent,
        handlers: [new MarkAccountAsTesterCommandHandler(accounts, accountQueries, clock)],
      },
      { event: MarkTesterAccountsCommandEvent, handlers: [new MarkTesterAccountsCommandHandler(accounts, clock)] },
      {
        event: UnmarkAccountAsTesterCommandEvent,
        handlers: [new UnmarkAccountAsTesterCommandHandler(accounts, accountQueries, clock)],
      },
      {
        event: RequestEmailVerificationCommandEvent,
        handlers: [new RequestEmailVerificationCommandHandler(accounts, emailCodes, clock, emailCodeTtlSeconds)],
      },
      { event: VerifyEmailCommandEvent, handlers: [new VerifyEmailCommandHandler(accounts, clock)] },
      {
        event: RequestPasswordResetCommandEvent,
        handlers: [
          new RequestPasswordResetCommandHandler(accounts, passwordResetTokens, clock, PASSWORD_RESET_TTL_SECONDS),
        ],
      },
      { event: ResetPasswordCommandEvent, handlers: [new ResetPasswordCommandHandler(accounts, hasher, clock)] },
      {
        event: ReplaceTemporaryPasswordCommandEvent,
        handlers: [new ReplaceTemporaryPasswordCommandHandler(accounts, hasher, clock)],
      },
      {
        event: ChangeEmailCommandEvent,
        handlers: [
          new ChangeEmailCommandHandler(accounts, administrators, hasher, twoFactorCodes, clock, machineClock),
        ],
      },
      { event: SetLanguageCommandEvent, handlers: [new SetLanguageCommandHandler(accounts)] },
      {
        event: DeclareTraderInformationCommandEvent,
        handlers: [new DeclareTraderInformationCommandHandler(accounts)],
      },
      { event: ClearTraderInformationCommandEvent, handlers: [new ClearTraderInformationCommandHandler(accounts)] },
      {
        event: PublishTermsCommandEvent,
        handlers: [new PublishTermsCommandHandler(terms, accountQueries, clock)],
      },
      { event: AcceptTermsCommandEvent, handlers: [new AcceptTermsCommandHandler(accounts, terms, clock)] },
      {
        event: LinkSubjectCommandEvent,
        handlers: [new LinkSubjectCommandHandler(delegatedTokens, links, accounts, clock)],
      },
      { event: UnlinkSubjectCommandEvent, handlers: [new UnlinkSubjectCommandHandler(links, clock)] },
      { event: UseAgentAccessCommandEvent, handlers: [new UseAgentAccessCommandHandler(agentAccesses, clock)] },
      {
        event: ConsentAgentAccessCommandEvent,
        handlers: [new ConsentAgentAccessCommandHandler(agentAccesses, clock)],
      },
      { event: RevokeAgentAccessCommandEvent, handlers: [new RevokeAgentAccessCommandHandler(agentAccesses, clock)] },
      {
        event: RequestApprovalCommandEvent,
        handlers: [new RequestApprovalCommandHandler(approvals, clock, approvalPage)],
      },
      { event: GrantApprovalCommandEvent, handlers: [new GrantApprovalCommandHandler(approvals, clock)] },
      { event: RefuseApprovalCommandEvent, handlers: [new RefuseApprovalCommandHandler(approvals, clock)] },
      { event: RetryApprovalCommandEvent, handlers: [new RetryApprovalCommandHandler(approvals, clock)] },
      {
        event: StartActingAsCommandEvent,
        handlers: [new StartActingAsCommandHandler(actingSessions, accounts, accountQueries, clock, approvalUses)],
      },
      {
        event: EndActingAsCommandEvent,
        handlers: [new EndActingAsCommandHandler(actingSessions, accountQueries, clock)],
      },
      { event: DescribePassportCommandEvent, handlers: [new DescribePassportCommandHandler(passports)] },
      { event: SetPassportVisibilityCommandEvent, handlers: [new SetPassportVisibilityCommandHandler(passports)] },
      {
        event: SetPassportPhotoCommandEvent,
        handlers: [
          new SetPassportPhotoCommandHandler(
            passports,
            passportPhotos,
            passport.normaliser ?? new SharpPassportPhotoNormaliser(),
            clock,
          ),
        ],
      },
      {
        event: SetPassportPhotoFromUrlCommandEvent,
        handlers: [
          new SetPassportPhotoFromUrlCommandHandler(
            passports,
            passportPhotos,
            passport.normaliser ?? new SharpPassportPhotoNormaliser(),
            passport.photos ?? NO_PHOTO_SOURCE,
            clock,
          ),
        ],
      },
      {
        event: OpenPassportPhotoUploadLinkCommandEvent,
        handlers: [
          new OpenPassportPhotoUploadLinkCommandHandler(
            passports,
            passport.uploadSecrets ?? new RandomPassportPhotoUploadSecrets(),
            passport.uploadPage ?? (secret => `/passport-photo/#${secret}`),
            clock,
          ),
        ],
      },
      {
        event: SetPassportPhotoByLinkCommandEvent,
        handlers: [
          new SetPassportPhotoByLinkCommandHandler(
            passports,
            passportPhotos,
            passport.normaliser ?? new SharpPassportPhotoNormaliser(),
            clock,
          ),
        ],
      },
      {
        event: RemovePassportPhotoCommandEvent,
        handlers: [new RemovePassportPhotoCommandHandler(passports, passportPhotos)],
      },
      {
        event: SetTravelPreferencesCommandEvent,
        handlers: [new SetTravelPreferencesCommandHandler(passports, passport.settingNames)],
      },
      {
        event: ReportPassportPhotoCommandEvent,
        handlers: [new ReportPassportPhotoCommandHandler(passports, passportReaders, clock)],
      },
    ],
    domainEvents: [
      {
        event: AccountClosedEvent,
        handlers: [new AccountClosedHandler(), new ErasePassportOnAccountClosedHandler(passports, passportPhotos)],
      },
      { event: PassportPhotoReportedEvent, handlers: [new PassportPhotoReportedHandler()] },
      { event: TermsPublishedEvent, handlers: [new TermsPublishedHandler()] },
      { event: TermsAnnouncedEvent, handlers: [new TermsAnnouncedHandler(accountQueries)] },
      { event: EmailVerificationRequestedEvent, handlers: [new EmailVerificationRequestedHandler()] },
      { event: PasswordResetRequestedEvent, handlers: [new PasswordResetRequestedHandler()] },
      { event: AccountInvitedEvent, handlers: [new AccountInvitedHandler()] },
      { event: PasswordResetEvent, handlers: [new PasswordResetHandler()] },
      { event: EmailChangedEvent, handlers: [new EmailChangedHandler()] },
      // The welcome stamp is announced, for Notifications to send the welcome email (ADR 145).
      { event: AccountWelcomedEvent, handlers: [new AccountWelcomedHandler()] },
      {
        event: AccountSuspendedEvent,
        handlers: [new AccountSuspendedHandler(), new AccountSuspensionDecidedHandler()],
      },
      {
        event: AccountReinstatedEvent,
        handlers: [new AccountReinstatedHandler(), new AccountReinstatementDecidedHandler()],
      },
      { event: AccountMarkedAsDemoEvent, handlers: [new AccountMarkedAsDemoHandler()] },
      { event: AccountUnmarkedAsDemoEvent, handlers: [new AccountUnmarkedAsDemoHandler()] },
      { event: AccountMarkedAsTesterEvent, handlers: [new AccountMarkedAsTesterHandler()] },
      { event: AccountUnmarkedAsTesterEvent, handlers: [new AccountUnmarkedAsTesterHandler()] },
      { event: AgentAccessRevokedEvent, handlers: [new AgentAccessRevokedHandler(linkQueries, providerGrants)] },
      // Accounts' own approved operation (ADR 158), beside the translation every other context hears.
      {
        event: ApprovalGrantedEvent,
        handlers: [new ApprovalGrantedHandler(), new RunApprovedActingHandler(approvalUses, clock)],
      },
      {
        event: ApprovalRetriedEvent,
        handlers: [new ApprovalRetriedHandler(), new RunApprovedActingHandler(approvalUses, clock)],
      },
      { event: ActingStartedEvent, handlers: [new ActingStartedHandler()] },
      { event: ActingEndedEvent, handlers: [new ActingEndedHandler()] },
    ],
    integrationEvents: [
      {
        event: CompanionInvitedIntegrationEvent,
        handlers: [
          new CompanionInvitedIntegrationEventHandler(accounts, hasher, temporaryPasswords, administrators, clock),
        ],
      },
      {
        event: ReportUpheldIntegrationEvent,
        handlers: [new PassportReportUpheldIntegrationEventHandler(passports, passportPhotos)],
      },
    ],
    queries: [
      new GetAccountQueryHandler(accountQueries),
      new GetMyAccountQueryHandler(accountQueries),
      new ExportMyDataQueryHandler(
        accountQueries,
        travellerBookings,
        travellerFavourites,
        travellerReceipts,
        clock,
        passportQueries,
      ),
      new GetMyPassportQueryHandler(
        passportQueries,
        accountQueries,
        passport.stays,
        passport.places,
        passport.appreciations,
        clock,
      ),
      new GetTravellerPassportQueryHandler(
        passportQueries,
        accountQueries,
        passportReaders,
        passport.stays,
        passport.places,
        passport.appreciations,
        clock,
      ),
      new GetPassportPhotoUploadLinkQueryHandler(passports, clock),
      new GetPassportPhotoQueryHandler(passportQueries, passportReaders),
      new GetOrganisationQueryHandler(organisationQueries, organisationListings),
      new GetMyOrganisationsQueryHandler(organisationQueries, organisationListings),
      new GetTraderInformationQueryHandler(accountQueries),
      new GetCurrentTermsQueryHandler(termsQueries, clock),
      new GetTermsQueryHandler(termsQueries),
      new GetMyLinksQueryHandler(linkQueries),
      new GetMyAgentsQueryHandler(agentAccessQueries),
      new GetMyApprovalsQueryHandler(approvalQueries, clock),
      new GetApprovalQueryHandler(approvalQueries, clock),
      new GetActingSessionQueryHandler(actingSessionQueries, accountQueries, clock),
      new FindAccountByEmailQueryHandler(accountQueries),
    ],
  });

  return {
    module,
    authenticate: bearerAuthenticator(
      tokens,
      accountQueries,
      { tokens: delegatedTokens, links: linkQueries, agents: agentAccessQueries },
      { sessions: actingSessionQueries, clock },
    ),
    accountQueries,
    organisationQueries,
    tokens,
  };
}
