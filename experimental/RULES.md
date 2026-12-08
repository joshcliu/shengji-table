# Shengji Table rules, version 3

This is a full-deck four-player Shengji variant. It includes declaration, a hidden eight-card bottom, singles, pairs, tractors, mixed top-card throws, trick points, dealer rotation, and level progression. Partners occupy alternating seats. Play advances anticlockwise.

The rule profile is explicit because Shengji has regional variations. Its foundation is [Pagat's four-player Tractor rules](https://www.pagat.com/kt5/tractor.html), with the house choices below. The implementation was written for this project; no third-party game engine source was copied.

- Two standard decks plus two small and two big jokers: 108 distinct physical cards, 200 points. Players receive 25 cards; eight remain in the bottom.
- After the host starts, every player receives one card every two seconds for 50 seconds, in the deck's dealer-first seat order. Anyone can declare using cards already dealt to them, without waiting for a turn. A ten-second calling window follows the last card; a new valid call leaves at least ten seconds to respond. A single level card < a matching level pair < small-joker pair < big-joker pair. Equal-strength overcalls are disallowed. A caller may reinforce their own single with the identical level pair, but cannot switch their own active call to another suit or jokers. Single jokers cannot declare. Server acceptance order resolves simultaneous calls. With no declaration, trump is selected from the bottom, even on the first hand; seat zero is the initial dealer in that case.
- The first hand's winning bidder becomes dealer. Later declarations select trump but do not transfer the dealer. The dealer takes the bottom, buries any eight cards, and leads.
- The effective trump suit includes all level cards and jokers, also for no-trump declarations. Off-suit level cards tie; only identical faces form pairs. Tractors require consecutive distinct strengths and skip the level rank in ordinary suits. Equal off-suit level pairs cannot be adjacent.
- This profile uses **pair-priority following**. Followers must supply the led effective suit and required pairs as far as possible. They need not supply consecutive pairs when following a tractor. Only a same-length consecutive tractor can beat a tractor. This follows the pair-priority formulation in the cited two-deck rules; a stricter tractor-priority profile is a future selectable variant.
- A top-card throw consists of a single effective suit and is checked as singles and pairs against every other hand, including partner. If a component can be beaten in suit, the move is reduced to its weakest beatable component, preferring a single before a pair. The attempted cards remain publicly exposed in the event history. There is no throw penalty and no forced challenger action.
- Ties go to the first play. Off-suit cards cannot win unless they form an all-trump response with the required shape. Mixed throws are overtrumped by a matching number of pairs; highest pair breaks ties when pairs were led, otherwise highest single.
- Fives score 5; tens and kings score 10. Attackers need 80. Winning the final trick earns the attackers bottom points multiplied by **2 × number of cards led**. Defenders gain 3 levels for a shutout, 2 for 5–35, and 1 for 40–75. Attackers take the deal at 80, gaining one level per additional 40 points. Defending wins move dealer to partner; attacking wins move dealer to the next seat. First team past Ace wins.

- Human card plays allow 60 seconds; burying the bottom allows five minutes. Expiry triggers one legal move by the heuristic policy; the seat stays human and gets the full allowance for its next turn. The timed deal and shared calling window are unchanged.

## Finding Friends (找朋友)

Open the Finding Friends tab for its own multiplayer table. Before dealing, the leader can click **Add seat** on the board or the minus on a bot to set up three to six seats. Each new seat starts with a bot. When every seat is occupied by a person and the lobby has fewer than six seats, a visitor can click **Add seat and join** to take a new seat immediately. Players take a bot’s seat when joining, and a bot returns when they leave. The number of hands stays fixed during a game. For private practice, choose Finding Friends in the Solo play lobby. Every two seats, rounded up, add one deck. The bottom is the largest size up to eight that leaves equal hands.

| Players | Decks | Cards per hand | Bottom | Attackers’ target |
| --- | --- | --- | --- | --- |
| 3 | 2 | 34 | 6 | 80 |
| 4 | 2 | 25 | 8 | 80 |
| 5 | 3 | 31 | 7 | 120 |
| 6 | 3 | 26 | 6 | 120 |

At three seats the dealer plays alone against the two attackers. The dealer calls one friend at four or five seats and two friends at six. Each call specifies a non-trump face and which played copy counts. The calls become public when the dealer buries the bottom. Only cards actually played count, including multiple copies in a pair or triple. If a call falls in the bottom or is fulfilled by the dealer or a previous friend, the dealer side can finish short. Partners bring their previously captured points with them.

Three decks allow matching triples, consecutive triples, and triple declarations. Follow the led suit, then match triples and pairs as far as possible. The bottom multiplier remains twice the number of cards led. Scoring thresholds and level steps are 40 and 20 points per deck, respectively. Each winning player advances individually. The next dealer is the next winning-side player in play order after the prior dealer. Empty seats use the heuristic bot with publicly revealed allegiances.
