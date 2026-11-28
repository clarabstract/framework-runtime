Feature: integrations.first-service

media-wishlist-service, built from its spec on this runtime and run
against the stub membership store, works end to end in its one
household: the chat credential adds and lists items over MCP, the
script credential lists and marks them over Connect, and both see
the same items with the same statuses.

Example: an item's way through
When the chat credential adds the movie Dune (2021) over MCP
And the script credential lists new items over Connect
Then Dune (2021) is among them, marked new
When the script credential marks it searching over Connect
And the chat credential lists items over MCP
Then Dune (2021) shows as searching

Example: each credential stays in its lane
When the script credential tries to add an item over Connect
Then it is refused with permission_denied
When the chat credential tries to mark an item over MCP
Then it gets a tool error saying it is not allowed

Example: obtained is final, on the wire
Given Dune (2021) has been marked obtained over Connect
When the script credential marks it searching over Connect
Then it is refused with failed_precondition
And the error names SearchingAfterObtained

Example: an unknown item
When the script credential marks an ID that matches no item
Then it is refused with not_found
