Feature: deploy.one-run-from-code

The owner puts a service built on the runtime online, sign-in and
database included, with one run that reads what it needs from the
service itself. The owner doesn't copy a name, scope, role or
address from one place to another by hand, and the service answers
a signed-in caller when the run ends; one that takes its tenancy
groups from the membership service answers whoever the owner has let
into it by then. Running it again with nothing changed changes
nothing.

Example: first run
Given a service that has never been set up
And the one-time accounts and credentials exist
When the owner runs the setup once
Then the service answers the owner's signed-in chat
And its scopes and roles are the ones its schema declares

Example: no image made beforehand
Given the owner's computer has the service's files and no Docker
And nobody has made an image of the service
When the owner runs the setup
Then the service that answers is the one in those files

Example: nothing changed
Given a service set up by an earlier run
When the owner runs the setup again
Then nothing is created, changed or removed

Example: a role added to the schema
Given a service set up by an earlier run
And a role its schema now allows that wasn't there before
When the owner runs the setup again
Then the owner has the new role on the admin page
And signing in through the chat app still gives the CHAT role only

Example: the service's login starts cleanly
When the service set up by the run starts
Then its startup wall check passes
