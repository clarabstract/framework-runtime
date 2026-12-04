Feature: deploy.one-run-from-code

The owner puts a service built on the runtime online, sign-in and
database included, with one run that reads what it needs from the
service itself. The owner doesn't copy a name, scope, role or
address from one place to another by hand, and the service answers
a signed-in caller when the run ends. Running it again with nothing
changed changes nothing.

Example: first run
Given a service that has never been set up
And the one-time accounts and credentials exist
When the owner runs the setup once
Then the service answers the owner's signed-in chat
And its scopes and roles are the ones its schema declares

Example: nothing changed
Given a service set up by an earlier run
When the owner runs the setup again
Then nothing is created, changed or removed

Example: a role added to the schema
Given a service set up by an earlier run
And a role its schema now allows that wasn't there before
When the owner runs the setup again
Then the run stops before changing anything, saying the role
And the service keeps working as before

Example: the service's login starts cleanly
When the service set up by the run starts
Then its startup wall check passes
