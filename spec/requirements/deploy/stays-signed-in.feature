Feature: deploy.stays-signed-in

The owner signs in to a service once and isn't made to do it again
more than once a year, however little a chat app is used in that
year. Coming back to the admin page never takes more than choosing
the account, while the browser is signed in to it, and one click
before that when Auth0 no longer remembers the browser. Signing in can
still be ended: when the owner takes an app's access away, that app
has to sign in again; and once an app and someone holding a copy of
its sign-in have both used it, both have to.

Scenario Outline: a chat app within the year
Given the owner signed in through the chat app eleven months ago
And has <used> since
When they use the service through it again
Then it answers without asking them to sign in

Examples:
| used              |
| used it each week |
| never used it     |

Scenario Outline: back on the admin page
Given the owner has used the admin page before in this browser
And they haven't signed out of the page
And the browser is still signed in to their Google account
And Auth0 <remembers> the browser
When they open the page
Then they are in after no more than <steps>
And they type no password

Examples:
| remembers           | steps                                |
| still remembers     | choosing the account                 |
| no longer remembers | one click, then choosing the account |

Example: access taken away
Given the owner has taken the chat app's access away
When the app's current token has lapsed
Then it can't get another until the owner signs in

Example: a copied sign-in
Given someone copied what keeps the chat app signed in
When both the copy and the app have been used to get a new token
Then neither can get another until the owner signs in
