Feature: auth.caller-from-token

The caller's user, tenant and roles come only from the token. The
user is the internal user ID the token carries, never the
provider's own subject. A request may name the tenant it is for,
and runs only if the token lists the caller in that tenant. A
request that names none runs in the tenant the token marks as the
default, or in its only tenant; if the token lists several and
marks none, the call is refused as bad input. The caller's roles
are those the token lists for that tenant that the service's schema
declares.

Example: one tenant, none named
Given a token listing household H with role CHAT
When the request names no tenant
Then the operation runs in H as a CHAT caller

Example: several tenants, none named
Given a token listing households H and G, with G as the default
When the request names no tenant
Then the operation runs in G

Example: several tenants, no default
Given a token listing households H and G and marking no default
When the request names no tenant
Then the call is refused as bad input

Example: a tenant other than the default
Given a token listing households H and G, with G as the default
When the request names household H
Then the operation runs in H

Example: a tenant the token doesn't list
Given a token listing household H only
When the request names household G
Then the call is refused as not allowed

Example: roles don't cross tenants
Given a token listing H with SCRIPT and G with CHAT
When a request for G calls an operation allowed only to SCRIPT
Then the call is refused as not allowed

Example: undeclared roles are dropped
Given a schema declaring the roles CHAT and SCRIPT
And a token listing household H with roles CHAT and ADMIN
When the request runs in H
Then the caller's roles are CHAT only

Example: the user is the internal ID
Given a token whose subject is google-oauth2|1234
And whose user claim is 01m71gwf76ejp9zprexytb7t17
When the request runs
Then the handler sees user 01m71gwf76ejp9zprexytb7t17

Example: no internal user
Given an otherwise valid token with no user claim
When the request runs
Then the call is refused as unauthenticated
