Feature: admin.sign-in-not-borrowed

Someone signed in on the admin page may hold every role a service
has. Nobody else can act through that sign-in or get hold of it: not
another website they visit, not a page that frames this one, not the
author of a text stored in a record, and not whoever uses the browser
after they sign out, unless that browser is still signed in to the
provider account that person signed in with. Signing out of the page
also ends that person's sign-in at the token issuer, so a password
account doesn't get back in without its password. The service's own
code, the page's own files and the token issuer are trusted.

Scenario Outline: stored text is only text
Given a record whose title is <title>
When the person views it on the page
Then the title is shown as those characters
And nothing in it runs, loads or becomes a link

Examples:
| title                                     |
| <script>alert(1)</script>                 |
| <img src=x onerror=alert(1)>              |
| javascript:alert(1)                       |
| [click](https://evil.example/)            |

Example: another website
Given the person is signed in on the page
When another website they visit sends the service a removal
Then nothing is removed

Example: a frame
When another website tries to show the page inside its own
Then the browser doesn't show it there

Example: nothing left behind
Given the person was signed in on the page and signed out
When someone else opens the page in the same browser
Then no operation runs until they sign in
And no token is in the browser's storage, cookies or history

Example: a sign-in the person didn't start
When a link from elsewhere brings a sign-in answer to the page
Then the page doesn't take it, and nobody is signed in

Scenario Outline: a token given by hand
When someone gives the page a token by hand in <mode>
Then the page <outcome>

Examples:
| mode        | outcome                |
| development | uses it                |
| test        | uses it                |
| production  | has no way to take one |
| no mode     | has no way to take one |

Example: signed out of a password account
Given the person signed in with an email address and a password
And has signed out of the page
When someone else starts a sign-in in the same browser
Then they don't get in without typing the password

Example: still signed in at another provider
Given the person signed in with Discord and signed out of the page
And the browser is no longer signed in to Discord
When someone else starts a sign-in with Discord in it
Then Discord asks them to sign in, and no operation runs until then
