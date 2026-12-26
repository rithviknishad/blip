from blip.utils.exceptions import ProviderUnavailableError


class UnusableAnswerError(ProviderUnavailableError):
    """
    The provider billed an answer that cannot be used, such as a cut-off or one without
    the tool. The usage is kept, so that the service can record what it cost.
    """

    def __init__(self, usage):
        super().__init__()
        self.usage = usage
