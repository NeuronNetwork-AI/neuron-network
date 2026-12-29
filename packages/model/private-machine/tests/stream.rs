use neuron_private_machine::{AnswerStream, Closing, Ending};

const CLOSING: Closing = Closing {
    ending: Ending::Finished,
    work: [5; 32],
};

fn pieces_for(letters: usize) -> Vec<Vec<u8>> {
    let mut stream = AnswerStream::new(&[1; 32], &[2; 32]);
    stream.write(&vec![b'a'; letters]);
    stream.finish(CLOSING);
    stream.collect()
}

#[test]
fn answers_of_different_lengths_look_the_same() {
    let lengths = [
        (0, 40),
        (9_906, 40),
        (9_907, 160),
        (40_387, 640),
        (162_307, 2_560),
        (649_987, 5_120),
    ];
    for (letters, count) in lengths {
        let pieces = pieces_for(letters);
        assert_eq!(pieces.len(), count, "{letters} letters");
        assert!(pieces.iter().all(|piece| piece.len() == 272));
    }
}

#[test]
fn a_machine_still_thinking_sends_pieces_of_the_same_size() {
    let mut stream = AnswerStream::new(&[1; 32], &[2; 32]);

    assert_eq!(stream.next().map(|piece| piece.len()), Some(272));
}
