# Farm policy briefing

A password-protected daily briefing on U.S. farm policy for high school Team Policy debaters. Each of the 11 topics opens with a short magazine-style story, then gives checked evidence cards with full citations, both sides of the argument, outside sources and a quiz.

This year's resolution: *Resolved: The United States Federal Government should substantially reform its agriculture policy.*

## Files

- `index.html`: the whole app
- `cite.js`: reads a web page for the Cite page, builds a Stoa citation and checks it against the page
- `evidence.enc`: stories, evidence cards, quizzes and explained words, locked with the password
- `live.enc`: daily updates, locked with the password and laid over the evidence when the page opens
- `lock.json`: what the page needs to turn the password into the key. It does not contain the password
- `tools/lock.py`: sets the password and locks the files. The readable `evidence.js` and `live.json` are never posted

Word-for-word quotes come only from U.S. government documents. Work by journalists, professors and advocacy groups is described in our own words and linked.

Students' points and saved cards stay in their own browser. Nothing is collected. The Cite page sends the web address a student enters to Jina Reader, or to Wikipedia's citation service if that fails, because a browser cannot open other websites by itself.

Not connected with Stoa or any government agency. Facts are checked with AI help, so open the original source before using a card in a round.
