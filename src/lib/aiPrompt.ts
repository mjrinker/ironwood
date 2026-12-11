// The prompt people paste into their own AI (ChatGPT, Claude, Gemini…) so it writes a routine
// pack Ironwood can import. Also the format description the MCP connector gives to AI clients.
import { PACK_FORMAT, PACK_VERSION } from './pack.ts';

export const PACK_FORMAT_GUIDE = `The file is JSON in this shape ("ironwood-pack" format, version ${PACK_VERSION}):

{
  "format": "${PACK_FORMAT}",
  "version": ${PACK_VERSION},
  "title": "Upper / Lower 4x",
  "description": "How to run it and how to progress.",
  "goal": "hypertrophy",            // strength | hypertrophy | general | endurance
  "level": "intermediate",          // beginner | intermediate | advanced
  "daysPerWeek": 4,
  "routines": [
    {
      "title": "Upper A",
      "notes": "Optional notes for the day.",
      "exercises": [
        { "exercise": "Bench Press (Barbell)", "restSeconds": 150,
          "sets": [ { "type": "warmup", "reps": 10 }, { "reps": 6, "repsMax": 8 }, { "reps": 6, "repsMax": 8 }, { "reps": 6, "repsMax": 8 } ] },
        { "exercise": "Lateral Raise (Dumbbell)", "superset": "A", "sets": 3, "reps": "12-15" },
        { "exercise": "Face Pull", "superset": "A", "sets": 3, "reps": "15-20" },
        { "exercise": "Zercher Hold Press", "sets": 3, "reps": 10 },
        { "exercise": "Plank", "sets": [ { "durationSeconds": 45 }, { "durationSeconds": 45 } ] }
      ]
    }
  ],
  "customExercises": [
    { "name": "Zercher Hold Press", "type": "weight_reps", "equipment": "barbell", "primaryMuscle": "shoulders" }
  ]
}

Rules:
- "sets" is either a list of sets or a number with "reps" (a number or a range like "8-12").
- A set may have: "type" (normal, warmup, dropset, failure), "reps", "repsMax" (top of a rep range), "durationSeconds", "distanceMeters", "restSeconds". Leave out weights: each person picks their own.
- Exercises with the same "superset" letter in a routine are done back to back.
- Use exact exercise names from Ironwood's library when one fits. Anything else goes in "customExercises" with a type (weight_reps, reps_only, weighted_bodyweight, assisted_bodyweight, duration, weight_duration, distance_duration, weight_distance) and a primary muscle (abdominals, abductors, adductors, biceps, calves, chest, forearms, glutes, hamstrings, lats, lower_back, neck, quadriceps, shoulders, traps, triceps, upper_back, full_body, cardio).
- For a program that changes week to week, add "weeks": N and give a routine "variants": [{ "fromWeek": 1, "toWeek": 4, "exercises": [...] }].`;

export interface PromptOptions {
  /** What the person wants, in their words. */
  request?: string;
  /** Library and custom exercise names to choose from. */
  exerciseNames?: string[];
  /** Ask the AI to return a downloadable file when it can, instead of a code block. */
  file?: boolean;
}

export function aiPrompt(o: PromptOptions = {}): string {
  const parts = [
    'You are helping me plan my training in Ironwood, a workout tracking app. Design a routine (or a split of several routines) for me and give it to me in the format below so I can import it.',
    'First ask me anything you need to know that I have not told you: my goal, experience, which days and how long I can train, what equipment I have, injuries or exercises to avoid. Keep it to a few questions at once. Then write the plan.',
    PACK_FORMAT_GUIDE,
    o.file
      ? 'When the plan is ready, give it to me as a downloadable file named something like "my-split.ironwood.json" if you can create files. Otherwise, put the whole JSON in one ```json code block. Add a short summary in plain words before it.'
      : 'When the plan is ready, put the whole JSON in one ```json code block, with a short summary in plain words before it.',
  ];
  if (o.exerciseNames?.length) parts.push(`Exercise names in Ironwood (use these exactly where they fit):\n${o.exerciseNames.join('; ')}`);
  if (o.request?.trim()) parts.push(`What I want:\n${o.request.trim()}`);
  return parts.join('\n\n');
}
