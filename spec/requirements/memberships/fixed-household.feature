Feature: memberships.fixed-household

Until the membership store exists, tokens for the first service
carry one fixed household. The owner's own login gets it with the
chat role, the script's client credential gets it with the script
role, and any other login gets no household at all. Every such
token carries an internal user ID, never only the provider's own,
and marks the household as the default tenant.

Example: the owner
When the owner logs in for the first service
Then the token lists the household with the CHAT role only
And it marks the household as the default
And it carries the owner's internal user ID

Example: the script
When the script gets a token with its client credential
Then the token lists the household with the SCRIPT role only
And it marks the household as the default
And it carries the script's internal user ID

Example: anyone else
When someone else logs in with their own account
Then the token lists no household
And every operation they call is refused as not allowed

Example: other services
When the owner gets a token for another service's audience
Then the token lists no household
