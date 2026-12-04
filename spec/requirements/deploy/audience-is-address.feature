Feature: deploy.audience-is-address

A hosted service's token audience is its public address followed by
/mcp, and that address is its Cloud Run run.app address unless the
service names a custom domain. The address is known before anything
is created, so the first run never ends with a token audience that
differs from where the service answers. Once a service has been set
up, its audience doesn't change without the owner choosing to make
a new API.

Example: the default address
Given a service with no custom domain
When the owner runs the setup
Then tokens for it name its run.app address followed by /mcp
And the service answers at that address

Example: a custom domain
Given a service that names wishlist.example.org
When the owner runs the setup for the first time
Then tokens for it name https://wishlist.example.org/mcp

Example: a name too long to predict the address
Given a service whose address label would be over 63 characters
When the owner runs the setup
Then it stops before creating anything, saying why

Example: changing the domain later
Given a service already set up on its run.app address
When the owner adds a custom domain and runs the setup
Then it stops before changing anything
And it says a new API and new apps would be needed
