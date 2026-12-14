export const reviewExample = `<a2ui>
surface("review")
$/approved = { first: false, second: false, third: false }
root = Card(child=Column(children=[
  Text(text="Review suggested edits", variant="heading"),
  Alert(text="Only approved edits will be sent."),
  Accordion(title="First suggestion", child=Markdown(text="**Shorten** the opening.")),
  Checkbox(label="Shorten the opening", value=$/approved/first),
  Divider(),
  Accordion(title="Second suggestion", child=Markdown(text="Make the ending clearer.")),
  Checkbox(label="Clarify the ending", value=$/approved/second),
  Divider(),
  Accordion(title="Third suggestion", child=Markdown(text="Increase title contrast.")),
  Checkbox(label="Increase title contrast", value=$/approved/third),
  Button(label="Send approved edits", action=Event("submit_review", {approved: $/approved}, userMessage="Apply the approved edits."))
]))
</a2ui>`;
