// What the student of the sample semester wrote, was given and planned (sampleData.js).

// By topic name. A card is [question, answer].
export const TOPIC_STUDY = {
  'Linked lists': {
    notes: `Each node holds a value and a link to the next node. The list only knows its head.

- Adding at the front: O(1)
- Finding position i: O(n), you have to walk there
- Removing: keep the node BEFORE the one you remove

Ask in office hours: when is a tail reference worth it?`,
    guide: {
      summary:
        'A linked list stores its items in separate nodes, each holding a link to the next one. That makes changes at the front cheap, but reaching an item in the middle means walking there from the head.',
      keyIdeas: [
        'The list keeps a reference to its first node, the head. The last node links to nothing.',
        'Adding or removing at the head takes constant time, because no other item moves.',
        'Getting an item by its position takes linear time, unlike in an array.',
      ],
      example:
        'To put 7 in front of 3 → 5, make a new node with the value 7, link it to the node with 3, then make it the head. The list is now 7 → 3 → 5, and neither old node changed.',
      mistakes: [
        'Moving the head before the new node links to the old one, which loses the rest of the list.',
        'Forgetting the empty list, where there is no first node to look at.',
      ],
      questions: [
        {
          question: 'Why does removing the last node of a singly linked list take linear time?',
          answer:
            'The node before it must stop linking to it, and the only way to find that node is to walk from the head.',
        },
        {
          question: 'When would you choose an array list instead?',
          answer: 'When you often need items by their position, which an array gives in constant time.',
        },
      ],
    },
    cards: [
      ['What does the last node of a singly linked list link to?', 'Nothing: its link is null.'],
      ['How long does adding at the front of a linked list take?', 'Constant time, O(1).'],
    ],
  },
  'Base cases': {
    notes: `Every recursive method needs a case that does NOT call itself.

Checklist: what is the smallest input? Does every call get closer to it?`,
    cards: [['What happens when a recursive method never reaches a base case?', 'The calls pile up until the stack overflows.']],
  },
  Backtracking: {
    guide: {
      summary:
        'Backtracking builds a solution one choice at a time. When a choice leads to a dead end, it undoes that choice and tries the next one.',
      keyIdeas: [
        'Each recursive call makes one choice and lets the next call handle the rest.',
        'Undoing the choice afterwards leaves everything as it was for the next try.',
        'Checking early whether a choice can still work skips whole groups of attempts.',
      ],
      example:
        'In a maze, step to an open neighbor and mark it. If every way on from there is blocked, remove the mark, step back and try another neighbor.',
      mistakes: [
        'Not undoing a choice, so later attempts start from the wrong state.',
        'Leaving out the base case that recognizes a finished solution.',
      ],
      questions: [
        {
          question: 'What are the three steps inside the loop of a typical backtracking method?',
          answer: 'Make a choice, call the method for the rest, then undo the choice.',
        },
      ],
    },
  },
  'Chain rule': {
    notes: `Outside first, then inside: (f(g(x)))' = f'(g(x)) · g'(x)

sin(x²) → cos(x²) · 2x
I keep forgetting the inside part. Do five more of these before Test 2!`,
    guide: {
      summary:
        'The chain rule finds the derivative of a function inside another. Take the derivative of the outer function, leave the inside as it is, then multiply by the derivative of the inside.',
      keyIdeas: [
        "The derivative of f(g(x)) is f'(g(x)) · g'(x).",
        'Name the inner function first: it is what you would work out first with a number for x.',
        'With more than two layers, use the rule again for each one, from the outside in.',
      ],
      example:
        'For (3x + 1)⁴ the inner function is 3x + 1. The outer part gives 4(3x + 1)³ and the inside gives 3, so the derivative is 12(3x + 1)³.',
      mistakes: [
        'Leaving out the derivative of the inside.',
        'Changing the inside while taking the derivative of the outside.',
      ],
      questions: [
        { question: 'What is the derivative of sin(5x)?', answer: '5cos(5x)' },
        {
          question: 'What is the derivative of (x² + 1)³?',
          answer: '6x(x² + 1)²: 3(x² + 1)² from the outside, times 2x from the inside.',
        },
      ],
    },
    cards: [
      ['What is the derivative of f(g(x))?', "f'(g(x)) · g'(x)"],
      ['What is the derivative of cos(x³)?', '−3x² · sin(x³)'],
    ],
  },
  'Limiting reactants': {
    notes: `Steps:
1. Balance the equation
2. Grams → moles for each reactant
3. Divide by its number in the equation. The smallest result runs out first
4. Use THAT one for the product`,
    cards: [
      ['How do you find the limiting reactant?', 'Divide the moles of each reactant by its coefficient. The smallest result is the limiting one.'],
      ['2 H₂ + O₂ → 2 H₂O with 3 mol H₂ and 2 mol O₂: what runs out first?', 'H₂: 3 ÷ 2 = 1.5 is less than 2 ÷ 1 = 2.'],
    ],
  },
  'Classical conditioning': {
    notes: `Pavlov: bell + food → the dog salivates. Later the bell alone is enough.

Food = unconditioned stimulus, bell = conditioned stimulus.
Extinction: bell without food, again and again, until the response fades.`,
    guide: {
      summary:
        'In classical conditioning, something neutral is paired with something that already causes a response. After enough pairings, the neutral thing causes the response by itself.',
      keyIdeas: [
        'An unconditioned stimulus, such as food, causes a response without any learning.',
        'A conditioned stimulus, such as a bell, only causes it after being paired with the first.',
        'The response fades when the bell keeps coming without food. This is called extinction.',
      ],
      example:
        'A song that played during a frightening car ride can make somebody tense months later. The song is the conditioned stimulus, and the tension is the conditioned response.',
      mistakes: ['Mixing it up with operant conditioning, where behavior changes because of what follows it.'],
      questions: [
        {
          question: 'In Pavlov’s experiment, what is the conditioned response?',
          answer: 'Salivating when the bell sounds, without any food.',
        },
      ],
    },
    cards: [['What is extinction in classical conditioning?', 'The response fades when the conditioned stimulus keeps coming alone.']],
  },
};

// The first ratings of topics that didn't start with only "good". Every later one is "good".
export const FIRST_RATINGS = {
  'Linked lists': ['hard'],
  Continuity: ['again'],
  'Circular buffers': ['again', 'good', 'again'],
  'Power rule': ['good', 'easy'],
  'Limiting reactants': ['again', 'again'],
  Neurons: ['good', 'again'],
};

// For each course: the percent aimed for, and [name, weight, score or null, highest score].
export const GRADES = {
  'cs-2114': {
    target: 90,
    items: [
      ['Quiz 1', 10, 17, 20],
      ['Project 1', 15, 92, 100],
      ['Project 2', 15, 88, 100],
      ['Midterm', 20, null, 100],
      ['Project 3', 15, null, 100],
      ['Final exam', 25, null, 100],
    ],
  },
  'math-1225': {
    target: 85,
    items: [
      ['Homework', 10, 95, 100],
      ['Test 1', 20, 78, 100],
      ['Test 2', 20, null, 100],
      ['Test 3', 20, null, 100],
      ['Final exam', 30, null, 100],
    ],
  },
  'chem-1035': {
    target: 80,
    items: [
      ['Quiz 1', 5, 14, 20],
      ['Quiz 2', 5, 17, 20],
      ['Exam 1', 20, 71, 100],
      ['Lab reports', 20, 88, 100],
      ['Exam 2', 20, null, 100],
      ['Final exam', 30, null, 100],
    ],
  },
  'psyc-1004': {
    target: 90,
    items: [
      ['Quiz 1', 20, 19, 20],
      ['Participation', 10, 10, 10],
      ['Exam 1', 40, null, 100],
      ['Reflection paper', 30, null, 50],
    ],
  },
};

// [title, course or null, days from today it is due or null, time or null, days from today it was done or null]
export const TODOS = [
  ['Email the TA about the quiz grade', 'cs-2114', -1, null, null],
  ['Hand in the lab report', 'chem-1035', 0, '17:00', null],
  ['Read pages 88 to 104', 'psyc-1004', 0, null, null],
  ['Homework 6', 'math-1225', 1, '23:59', null],
  ['Practice midterm', 'cs-2114', 3, null, null],
  ['Sign up for a study participation slot', 'psyc-1004', 6, null, null],
  ['Pick a topic for the reflection paper', 'psyc-1004', null, null, null],
  ['Return the library books', null, null, null, null],
  ['Homework 5', 'math-1225', -2, '23:59', -2],
  ['Buy safety goggles', 'chem-1035', null, null, -4],
];
