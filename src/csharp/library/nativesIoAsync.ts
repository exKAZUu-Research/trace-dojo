import { defineNatives } from '../natives';
import { synchronousAsync } from './synchronousAsync';

/** The async members of files, readers, writers, and streams, which do their synchronous counterparts' work at once. */
defineNatives(
  Object.fromEntries(
    [
      'System.IO.TextWriter.FlushAsync',
      'System.IO.TextWriter.DisposeAsync',
      'System.IO.TextWriter.WriteAsync',
      'System.IO.TextWriter.WriteLineAsync',
      'System.IO.Stream.FlushAsync',
      'System.IO.Stream.DisposeAsync',
      'System.IO.Stream.ReadAsync',
      'System.IO.Stream.WriteAsync',
      'System.IO.TextReader.ReadLineAsync',
      'System.IO.TextReader.ReadToEndAsync',
      'System.IO.TextReader.ReadBlockAsync',
      ...[
        'ReadAllText',
        'ReadAllLines',
        'WriteAllText',
        'WriteAllLines',
        'AppendAllText',
        'AppendAllLines',
        'ReadAllBytes',
        'WriteAllBytes',
        'AppendAllBytes',
      ].map((name) => `System.IO.File.${name}Async`),
    ].map((name) => [name, synchronousAsync])
  )
);
