Feature: jsonrpc.batches

A batch of calls is accepted up to a cap. Its calls run one after
another in the order sent, each in its own transaction, so one call
failing leaves the others' effects in place. A batch over the cap
is refused whole before any call runs. The replies come back in one
array.

Background:
Given a batch cap of 20 calls

Example: one failure doesn't undo the others
When a caller sends a batch adding Dune, Dune again, then Alien
Then Dune and Alien are on the list
And the reply for the second call is the declared duplicate error

Example: order is kept
When a caller sends a batch adding Dune and then removing Dune
Then Dune isn't on the list

Example: over the cap
When a caller sends a batch of 21 calls that each add an item
Then the whole batch is refused
And no item is added

Example: an empty batch
When a caller sends an empty batch
Then the caller gets a single error with code -32600
