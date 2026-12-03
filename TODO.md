# TODO

## Risk score

The score functions exist and stored scores are only read. A sandbox invoice is scored from the current organisation scores when it is created. Nothing else writes scores.

- Run the update: recompute each organisation score from its baseline and repaid history, then write each invoice score from the seller and obligor mix.
- Add an admin control panel for it. That panel sets a score by hand (baseline and current score together) and edits the weights in `risk_parameters` before a run.

## Defaults

Payment default is not part of the flow yet. Incorporate it: what happens when an obligor does not pay, including how that changes the invoice and the scores.

## Credit limits

Credit limits are not enforced. A bid or a sale must be refused when it would take an organisation past its limit.
