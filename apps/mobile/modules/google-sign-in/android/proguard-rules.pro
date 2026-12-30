# The credentials library finds its Play services part by name.
-if class androidx.credentials.CredentialManager
-keep class androidx.credentials.playservices.** { *; }
