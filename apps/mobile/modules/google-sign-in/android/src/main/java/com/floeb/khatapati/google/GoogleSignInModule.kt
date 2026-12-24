package com.floeb.khatapati.google

import android.util.Log
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class GoogleSignInException(reason: String, cause: Throwable? = null) : CodedException("Google sign-in failed: $reason", cause)

/** Opens Google's own window to choose an account, and brings back the statement (ID token) that Google signs for our server. */
class GoogleSignInModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("GoogleSignIn")

    // Null means that the person closed the window.
    AsyncFunction("signIn") Coroutine { clientId: String, nonce: String ->
      val activity = appContext.throwingActivity
      val option = GetSignInWithGoogleOption.Builder(clientId).setNonce(nonce).build()
      try {
        val credential = CredentialManager.create(activity)
          .getCredential(activity, GetCredentialRequest.Builder().addCredentialOption(option).build())
          .credential
        if (credential !is CustomCredential || credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
          throw GoogleSignInException("unexpected ${credential.type}")
        }
        GoogleIdTokenCredential.createFrom(credential.data).idToken
      } catch (e: GetCredentialException) {
        Log.w("GoogleSignIn", "${e.type}: ${e.errorMessage}")
        // Google also reports an app it does not know, by package and signing key, as cancelled. Only then a number in brackets comes first.
        if (e is GetCredentialCancellationException && e.errorMessage?.startsWith("[") != true) null
        else throw GoogleSignInException(e.type, e)
      }
    }
  }
}
