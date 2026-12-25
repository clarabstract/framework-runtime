Feature: memberships.named-groups

Every tenancy group has a name, which the owner can change. The admin
page says which tenancy group a person is working in by its name, not
its ID. Where the person can choose between several, each choice
shows its ID beside its name, so that no name can pass for another
group. A token without names still works, and the page then shows the
ID. A changed name shows once the token is renewed. A name is only
text for people: it never decides who may do what.

Example: the name, not the ID
Given Ana is in one tenancy group, called Home
When Ana opens the admin page of the wishlist
Then it says that Ana is working in Home
And doesn't show the ID in place of the name

Example: a new name
Given Ana has the admin page open, in the group called Home
When the owner renames it to Maple Street
Then once Ana's token is renewed the page says Maple Street

Example: two groups with one name
Given a token that lists two tenancy groups, both called Home
When the person chooses which to work in
Then each choice shows its own ID beside the name

Example: a token without names
Given a token that lists a tenancy group and no name for it
When the person opens the admin page
Then they are in, and the page shows the group's ID

Scenario Outline: a name gives nothing
Given a member of the wishlist whose tenancy group is called <name>
When they sign in and call an operation only an admin may call
Then it is refused as not allowed

Examples:
| name   |
| SCRIPT |
| admin  |
