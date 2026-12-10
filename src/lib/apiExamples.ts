// The API explorer's example queries. Plain data, so tests can check them against the schema.

const weekAgo = () => new Date(Date.now() - 7 * 86400000).toISOString();

export const EXAMPLES: { name: string; query: string; variables?: () => string; writes?: boolean }[] = [
  {
    name: 'Recent workouts',
    query: `query RecentWorkouts {
  workouts(pageSize: 5) {
    totalCount
    items {
      title
      startTime
      durationSeconds
      volumeKg
      exercises {
        exercise { title }
        sets { type weightKg reps }
      }
    }
  }
}`,
  },
  {
    name: 'Search notes',
    query: `query SearchNotes {
  workouts(pageSize: 20, filter: { search: "felt" }) {
    totalCount
    items {
      title
      startTime
      description
      exercises {
        exercise { title }
        notes
      }
    }
  }
}`,
  },
  {
    name: 'Profile',
    query: `query Profile {
  me { name createdAt }
  workoutCount
}`,
  },
  {
    name: 'Routines',
    query: `query Routines {
  routines(pageSize: 20) {
    items {
      title
      folder { title }
      exercises {
        exercise { title }
        sets { weightKg reps }
      }
    }
  }
}`,
  },
  {
    name: 'Exercises',
    query: `query Exercises {
  exercises(pageSize: 20) {
    totalCount
    items { id title equipment primaryMuscleGroup isCustom }
  }
}`,
  },
  {
    name: 'Measurements',
    query: `query Measurements {
  bodyMeasurements(pageSize: 10) {
    items { date weightKg bodyFatPercent waistCm }
  }
}`,
  },
  {
    name: 'Gyms',
    query: `query Gyms {
  gyms {
    items {
      title
      unit
      barWeight
      plates { size pairs }
      weightSteps {
        equipment
        steps { min max tiers { step upTo } }
      }
      machines { title kind startingWeight }
    }
  }
}`,
  },
  {
    name: 'Changes this week',
    query: `query Changes($since: DateTime!) {
  workoutEvents(since: $since, pageSize: 20) {
    totalCount
    items {
      type
      id
      deletedAt
      workout { title updatedAt }
    }
  }
}`,
    variables: () => JSON.stringify({ since: weekAgo() }, null, 2),
  },
  {
    name: 'Log body weight',
    writes: true,
    query: `mutation LogWeight($kg: Float!) {
  createBodyMeasurement(input: { weightKg: $kg }) {
    id
    date
    weightKg
  }
}`,
    variables: () => JSON.stringify({ kg: 80 }, null, 2),
  },
];
