# ASARC adjudication

Digital judging for the Australian Smooth & Rhythm Classic: judges mark on tablets, the
scrutineer checks and publishes, and results go straight to results sheets, the heat tracker
and the scoreboard.

## Screens

| Tab | Who | What it does |
| --- | --- | --- |
| Judge | Adjudicators, on tablets (phones work too) | Sign in with a PIN. Tap couples in finishing order; places are colour coded (gold, silver, bronze, then blue, teal, purple, pink). In semis, tap the couples to recall. "Follow the floor" jumps to whatever heat is on. |
| Invigilator | Invigilator, on a tablet or phone | Sign in with the invigilator PIN. Follows the floor; tap a couple to log a warning or call a DQ (issue type, dance, note). Works offline like the judges' cards. Reports are private. "Notice for the professional" makes a printable notice (or text to send) with all of a couple's warnings and DQs, and records who it was given to. |
| Scrutineer | Scrutineer's desk | Running order with which judges are in, put heats on the floor, check marks, settle recall ties, publish or withdraw results, unlock a judge's card. Decide invigilator reports: confirm or reject a DQ call, upgrade or dismiss a warning, and record which professional was told. A heat can't be published while a DQ call is undecided; a confirmed DQ drops the couple from that heat and the other couples' marks close up. |
| Results | Anyone | Full results sheets with every judge's marks and skating notes. Print or copy as text. |
| Heat tracker | Marshalling screen, phones | Heat on the floor, the next heat ("Up next · in marshalling now"), the two after ("Head to marshalling") and their bibs. Results drop in as they are published. |
| Scoreboard | Main projector, phones | Latest published results only, rotating. |
| Setup | Scrutineer | Competition name, judges and PINs, import couples and heats from the Mastersheet, clear all marks. |

## Judge-only tablets

Open **`/judge`** (for example `https://asarc-adjudication.netlify.app/judge`) on a dedicated
adjudicator tablet. That device is then locked to the judge sign-in and marking screens: the other
tabs are hidden, and typing another tab's address goes back to the judge screen. The lock is kept on
the device through reloads and restarts, and "Add to Home screen" opens straight into the judge view.
To unlock the tablet, tap "Unlock this tablet (scrutineer only)" under the sign-in card and enter the
scrutineer PIN.

## Scoring rules

* Each judge ranks every couple 1st to last. A couple's total is the sum of the judges' places; lowest wins.
* A tie on total is broken with the skating system (Rules 5 to 8: majority at each place, greater majority, then lower sum). If skating can't separate them, the tied place stands (shown as 2nd=).
* Multi-dance events (Triple Dance, Championships, 9 Dance): each dance is placed on its own as above, then the dance placings are added. Ties go to Rule 10 (more dances placed at or above the place, then lower sum of those placings), then Rule 11 (all judges' marks taken as one dance), else the tied place stands.
* Semi-finals: judges mark recall crosses. The top tallies go through; a tie at the cut-off is shown to the scrutineer, who chooses to take all tied couples or none. Recalled couples fill the final automatically.

The scoring lives in `src/engine.js` and is covered by `node --test tests/engine.test.js`.

## How the live system works

* **Hosting:** the app is plain static files (no build step). Any static host works.
* **Database:** [Supabase](https://supabase.com). Set up with `supabase/schema.sql`.
* **Offline safety:** a judge's card is saved on the tablet first, then sent. If the wifi drops, the
  tablet keeps it and sends it when the connection returns, even after a reload. The top bar shows
  "Live", or how many cards are waiting.
* **Security:** the public can read the heats, couples, judge names and published results. Judges'
  raw marks are only readable by the scrutineer until a heat is published. Every change needs a PIN
  checked in the database; PINs are stored hashed and 5 wrong tries lock that name for 10 minutes.

## Setting up a new competition

1. In Supabase, open **SQL Editor**, paste `supabase/schema.sql` and run it. (Already done for the `asarc-adjudication` project.)
2. In **Project Settings → API**, copy the Project URL and the `anon` public key into `config.js`. (Never the `service_role` key.)
3. Publish the folder to the web host.
4. Open the site and go to **Scrutineer**. The first visit asks you to choose the scrutineer PIN, so do this straight after the first deploy. Then in **Setup** set each judge's name and PIN, and import couples and heats (paste from the Mastersheet's Couples and Schedule tabs).

With `config.js` left blank the app runs in **demo mode**: everything stays in one browser, with sample heats from ASARC 2026.

## Development

* `node --test tests/engine.test.js`: scoring rules.
* `tests/harness/harness.html`: three simulated devices (judge, scrutineer, tracker) against an in-browser stand-in for the database, including a judge going offline mid-heat. Serve the repo on three ports (8700, 8701, 8702) and open `http://127.0.0.1:8700/tests/harness/harness.html`; the page title reads `ALL PASS` when every check passes.
* `python3 tools/build-artifact.py`: bundles a single-file demo for sharing.
