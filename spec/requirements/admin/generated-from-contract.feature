Feature: admin.generated-from-contract

A service has an admin page at its own address, where a signed-in
person can run by hand every operation their roles and scopes allow,
and is offered no other. The service's author writes nothing for it:
what it shows comes from the service's schema and entity specs, and
follows them when they change. It adds nothing a caller couldn't do
otherwise: a change no operation makes can't be made there either.
A service can turn the page off, and has none where GraphQL is off.

Example: a service nobody wrote a page for
Given a service that keeps notes, with nothing written for its page
When a person holding every role signs in on the page
Then they can list notes, add one and remove one

Example: a new operation
Given a service whose author adds an operation archiveNote
When the service is started again and a person opens the page
Then archiveNote is there, with its description from the schema

Scenario Outline: only what the caller may do
Given addNote allows only EDITOR and listNotes allows any role
When a person holding <roles> with the <scope> scope signs in
Then the page offers <offered>

Examples:
| roles  | scope          | offered                |
| EDITOR | read and write | listNotes and addNote  |
| EDITOR | read           | listNotes only         |
| READER | read and write | listNotes only         |

Example: a service in production
Given the service runs in production with no documents of its own
When a person signs in on the page and lists notes
Then the notes are shown

Scenario Outline: switched off
Given a service with <setting>
When someone opens the page's address
Then they get the same answer as at any address nothing serves

Examples:
| setting            |
| its page turned off |
| GraphQL turned off  |
