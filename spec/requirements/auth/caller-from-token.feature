Feature: auth.caller-from-token

The caller's user, tenant and roles come only from the token. The
user is the internal user ID the token carries, never the provider's
own subject, and a token that carries none is refused as
unauthenticated, whatever else it holds: that is checked first. A
request may name the tenant it is for, and runs only if the token
lists the caller in that tenant. Every surface takes the name in the
request's Tenant-Id header. An MCP client often can't set a header,
so over MCP the tenant argument of a tool call names it just as
well. Nothing else in a request picks the tenant. A request that
names none runs in the tenant the token marks as the default, or in
its only tenant; if the token lists several and marks none, the call
is refused as bad input. A tenant the token lists twice, in different
letter case, counts as not listed. What is left is then never taken as
the only tenant: a request that names none, with no default marked, is
refused as bad input. A token that carries a user but lists no
tenant, or marks a default it doesn't list, is refused as not
allowed. The caller's roles are those the token lists for that
tenant that the service's schema declares. Any other role name is
dropped, whatever it looks like, and never makes the token invalid.
Roles that aren't given as a list count as none for that tenant.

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
When the request's Tenant-Id header names household H
Then the operation runs in H

Example: a tenant the token doesn't list
Given a token listing household H only
When the request's Tenant-Id header names household G
Then the call is refused as not allowed

Example: roles don't cross tenants
Given a token listing H with SCRIPT and G with CHAT, H the default
When a request naming G in its header calls a SCRIPT-only operation
Then the call is refused as not allowed
And the operation never runs

Scenario Outline: every surface takes the header
Given a token listing households H and G, with G as the default
And households H and G each have one item
When the caller lists items over <surface>, naming H in the header
Then it gets H's item only

Examples:
| surface  |
| GraphQL  |
| MCP      |
| REST     |
| JSON-RPC |
| Connect  |

Example: over MCP, the argument alone names the tenant
Given a token listing households H and G, with G as the default
And households H and G each have one item
When the caller calls the list tool with tenant H and no header
Then it gets H's item only

Scenario Outline: an argument can't pick an unlisted tenant
Given a token listing household H only
And households H and K each have one item
When the caller lists items over <surface>, passing argument tenant K
Then K's item is not in the answer

Examples:
| surface  |
| GraphQL  |
| MCP      |
| REST     |
| JSON-RPC |
| Connect  |

Scenario Outline: memberships that don't add up
Given a token that carries a user ID
And lists <tenants>, marking <default> as default
When the request names no tenant
Then the call is refused as not allowed
And the operation never runs

Examples:
| tenants      | default |
| no household | none    |
| H only       | G       |
| H and G      | K       |

Example: a tenant listed twice leaves one, none named
Given a token listing household H twice, in different letter case
And listing household G once and marking no default
When the request names no tenant
Then the call is refused as bad input
And the operation never runs

Example: a tenant listed twice leaves one, and it is named
Given a token listing household H twice, in different letter case
And listing household G once and marking no default
When the request's Tenant-Id header names household G
Then the operation runs in G

Example: a tenant listed twice can't be named
Given a token listing household H twice, in different letter case
And listing household G once and marking no default
When the request's Tenant-Id header names household H
Then the call is refused as not allowed

Example: a tenant listed twice can't be the default
Given a token listing household H twice, in different letter case
And listing household G once and marking H as the default
When the request names no tenant
Then the call is refused as not allowed

Example: the only tenant listed twice leaves none
Given a token listing household H twice, in different letter case
And listing no other household and marking no default
When the request names no tenant
Then the call is refused as not allowed

Example: undeclared roles are dropped
Given a schema declaring the roles CHAT and SCRIPT
And a token listing household H with roles CHAT and ADMIN
When the request runs in H
Then the caller's roles are CHAT only

Example: an odd role name is dropped like any other
Given a schema declaring the roles CHAT and SCRIPT
And a token listing household H with roles CHAT and house-admin
When the request runs in H
Then the caller's roles are CHAT only

Example: roles that aren't a list
Given a token listing household H with its roles given as one word
When the caller calls an operation that allows CHAT
Then the call is refused as not allowed
And the token is not refused as unauthenticated

Example: the user is the internal ID
Given a token whose subject is google-oauth2|1234
And whose user claim is 01m71gwf76ejp9zprexytb7t17
When the request runs
Then the handler sees user 01m71gwf76ejp9zprexytb7t17

Example: no internal user
Given an otherwise valid token with no user claim
When the request runs
Then the call is refused as unauthenticated

Example: neither a user nor a household
Given a signed token with no user claim that lists no household
When the request runs
Then the call is refused as unauthenticated
